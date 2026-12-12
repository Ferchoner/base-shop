import { Injectable } from '@nestjs/common';
import {
  AuditTrail,
  changesBetween,
  Clock,
  type DomainEvent,
  DomainEventPublisher,
  eventMetadata,
  assertVersion,
  InvalidStateTransitionError,
  type Money,
  newId,
  NotFoundError,
  toId,
  TransactionManager,
} from '../../../shared-kernel/index.js';
import {
  type OrderId,
  Payment,
  type PaymentId,
  type PaymentMethod,
  type PaymentProvider,
  type RefundId,
  type StaffId,
} from '../domain/payment.js';
import {
  ManualPaymentsDisabledError,
  ProviderNotEnabledError,
} from '../domain/payment-errors.js';
import { PaymentSettingsRepository } from '../domain/payment-settings.repository.js';
import { PaymentRepository } from '../domain/payment.repository.js';
import {
  type PaymentMovements,
  PaymentsQueries,
  type PaymentView,
} from './payments.queries.js';

export type {
  CaptureMovement,
  CollectionView,
  PaymentMovements,
  PaymentView,
  RefundMovement,
  RefundView,
} from './payments.queries.js';

/** What Ordering tells of the order a payment is for: its total is the amount (BR-PAY-02). */
export interface PaymentRequest {
  readonly orderId: string;
  /** The public code, without the dash (ADR-0049). */
  readonly orderCode: string;
  readonly amount: Money;
}

/** What the customer must do to pay (API_SPEC.md §16.2): for the manual method, pay in the store (ADR-0055). */
export interface PaymentAction {
  readonly type: 'PAY_IN_STORE';
  /** The public code of the order, without the dash. */
  readonly orderCode: string;
  readonly amount: Money;
  readonly instructions: string;
}

export interface PaymentStart {
  readonly payment: PaymentView;
  readonly action: PaymentAction;
  /** False when the payment was already started with the same provider. */
  readonly started: boolean;
}

/** Published when the refund of a payment completes; Ordering marks its order refunded (ADR-0051, ADR-0135). */
export interface RefundCompleted extends DomainEvent<'RefundCompleted'> {
  readonly refundId: RefundId;
  readonly paymentId: PaymentId;
  readonly orderId: OrderId;
  readonly amount: Money;
}

/** Published when a payment is captured; Ordering marks its order paid (UC-ORD-09, ADR-0133). */
export interface PaymentCaptured extends DomainEvent<'PaymentCaptured'> {
  readonly paymentId: PaymentId;
  readonly orderId: OrderId;
  readonly amount: Money;
}

/** A payment made in the store, as the staff registers it (ADR-0161, ADR-0163). */
export interface ManualCollectionRequest {
  readonly reference: string;
  readonly method: PaymentMethod | null;
  readonly note: string | null;
  readonly registeredBy: StaffId;
}

const PAY_IN_STORE_INSTRUCTIONS =
  'Presenta este código en la tienda para pagar.';

/**
 * Public API of Payments for Ordering (ADR-0005, ADR-0134). Ordering uses Payments, and Payments never uses
 * Ordering: Ordering checks the order and sends its total, and Payments answers with events. Every operation
 * joins the transaction of its caller, which holds the order locked.
 */
@Injectable()
export class PaymentsFacade {
  constructor(
    private readonly payments: PaymentRepository,
    private readonly queries: PaymentsQueries,
    private readonly events: DomainEventPublisher,
    private readonly audit: AuditTrail,
    private readonly transactions: TransactionManager,
    private readonly clock: Clock,
    private readonly settings: PaymentSettingsRepository,
  ) {}

  /**
   * Whether the store takes payments in person (ADR-0162): read on every call, without a cache, so every
   * instance of the API sees a change at once.
   */
  async manualPaymentsEnabled(): Promise<boolean> {
    return (await this.settings.find()).manualPaymentsEnabled;
  }

  /**
   * Checked before anything else, so a disabled method answers the same whatever the order (ADR-0040).
   *
   * @throws ManualPaymentsDisabledError when the staff cannot register payments made in the store.
   */
  async assertManualPaymentsEnabled(): Promise<void> {
    if (!(await this.manualPaymentsEnabled())) {
      throw new ManualPaymentsDisabledError();
    }
  }

  /**
   * Checked before reading the order, like any validation of the request (API_SPEC.md §16.2).
   *
   * @throws ProviderNotEnabledError: the manual method only while a superadmin keeps it on (ADR-0162), PayPal
   *   never until it is verified (BR-PAY-13).
   */
  async assertProviderEnabled(provider: PaymentProvider): Promise<void> {
    if (provider !== 'MANUAL' || !(await this.manualPaymentsEnabled())) {
      throw new ProviderNotEnabledError(provider);
    }
  }

  /**
   * Starts the payment of an order with a provider (UC-PAY-01), or answers the one already started with it.
   *
   * @throws ProviderNotEnabledError; InvalidStateTransitionError when the order already has a payment with
   *   another provider, or one that is no longer pending.
   */
  async start(
    order: PaymentRequest,
    provider: PaymentProvider,
  ): Promise<PaymentStart> {
    await this.assertProviderEnabled(provider);
    return this.transactions.run(async () => {
      const existing = await this.payments.findByOrder(orderIdOf(order));
      if (existing !== null) {
        if (existing.provider !== provider || existing.status !== 'PENDING') {
          throw new InvalidStateTransitionError(
            existing.status,
            `start a ${provider} payment`,
          );
        }
        return this.started(existing, false);
      }
      const now = this.clock.now();
      const payment = Payment.start({
        id: newId<'Payment'>(),
        orderId: orderIdOf(order),
        orderCode: order.orderCode,
        provider,
        amount: order.amount,
        now,
      });
      await this.payments.insert(payment, now);
      return this.started(payment, true);
    });
  }

  /**
   * Registers a payment made in the store for what is still to collect of the order (UC-PAY-02, ADR-0055): its
   * total, or its balance after partial payments (ADR-0174), with how the store collected it (ADR-0161), creating
   * the payment when the customer never started it, and publishes `PaymentCaptured` (BR-PAY-10). Audited, with the
   * note as its reason.
   *
   * @throws ManualPaymentsDisabledError; InvalidStateTransitionError when the payment is not a pending manual
   *   one, such as one already captured.
   */
  async captureManually(
    order: PaymentRequest,
    input: ManualCollectionRequest,
  ): Promise<void> {
    await this.collect(order, input, null);
  }

  /**
   * Registers a partial payment made in the store (ADR-0174): part of what is still to collect of the order, or all
   * of it, creating the payment when it was never started. The payment stays pending until the partial payments add
   * up to the total; the one that completes it publishes `PaymentCaptured`, like a capture. Audited as
   * `payments.partial-payment`, with the note as its reason.
   *
   * @returns whether this one captured the payment.
   * @throws ManualPaymentsDisabledError; InvalidStateTransitionError when the payment is not a pending manual one;
   *   InvalidValueError for an amount that is not above zero; AmountOverBalanceError for one over the balance.
   */
  collectPartially(
    order: PaymentRequest,
    input: ManualCollectionRequest & { amount: Money },
  ): Promise<boolean> {
    return this.collect(order, input, input.amount);
  }

  /** A capture, for the balance, when `amount` is `null`; a partial payment otherwise. */
  private async collect(
    order: PaymentRequest,
    input: ManualCollectionRequest,
    amount: Money | null,
  ): Promise<boolean> {
    await this.assertManualPaymentsEnabled();
    return this.transactions.run(async () => {
      const now = this.clock.now();
      const existing = await this.payments.findByOrder(orderIdOf(order));
      const payment =
        existing ??
        Payment.start({
          id: newId<'Payment'>(),
          orderId: orderIdOf(order),
          orderCode: order.orderCode,
          provider: 'MANUAL',
          amount: order.amount,
          now,
        });
      const before = {
        status: payment.status,
        capturedAmount: payment.snapshot.capturedAmount.amount,
      };
      const collection = {
        reference: input.reference,
        method: input.method,
        note: input.note,
        registeredBy: input.registeredBy,
        now,
      };
      const captured =
        amount === null
          ? (payment.captureManually(collection), true)
          : payment.collectManually({ ...collection, amount });
      if (existing === null) {
        await this.payments.insert(payment, now);
      } else {
        await this.payments.save(payment, now);
      }
      await this.audit.record({
        action:
          amount === null
            ? 'payments.manual-capture'
            : 'payments.partial-payment',
        resource: { type: 'payment', id: payment.id },
        changes:
          amount === null
            ? changesBetween(
                { status: before.status, method: null },
                { status: payment.status, method: input.method },
              )
            : changesBetween(
                { ...before, method: null },
                {
                  status: payment.status,
                  capturedAmount: payment.snapshot.capturedAmount.amount,
                  method: input.method,
                },
              ),
        ...(input.note === null ? {} : { reason: input.note }),
      });
      if (captured) {
        const event: PaymentCaptured = {
          ...eventMetadata('PaymentCaptured', now),
          paymentId: payment.id,
          orderId: payment.orderId,
          amount: payment.amount,
        };
        this.events.publish(event);
      }
      return captured;
    });
  }

  /**
   * Starts the full refund of the payment of a cancelled order (UC-PAY-03, ADR-0051), in the transaction of the
   * cancellation. Starting it again changes nothing.
   *
   * @throws InvalidStateTransitionError when the payment was not captured.
   */
  startRefund(orderId: string): Promise<void> {
    return this.transactions.run(async () => {
      const payment = await this.payments.findByOrder(toId<'Order'>(orderId));
      // Ordering only refunds orders whose payment it was told was captured.
      if (payment === null) {
        throw new Error(`Order ${orderId} has no payment to refund`);
      }
      const now = this.clock.now();
      if (payment.startRefund(newId<'Refund'>(), now)) {
        await this.payments.save(payment, now);
      }
    });
  }

  /**
   * Cancels the pending payment of an order cancelled before it was paid (ADR-0135). What its partial payments
   * collected is kept, or, with `refundDeposits`, its refund starts in the same transaction (ADR-0174).
   */
  cancelPending(orderId: string, refundDeposits = false): Promise<void> {
    return this.transactions.run(async () => {
      const payment = await this.payments.findByOrder(toId<'Order'>(orderId));
      if (!payment?.cancelIfPending()) return;
      const now = this.clock.now();
      if (refundDeposits && payment.hasPartialPayments) {
        payment.startRefund(newId<'Refund'>(), now);
      }
      await this.payments.save(payment, now);
    });
  }

  /**
   * Registers the refund of a manual payment, made outside the system (UC-PAY-06, ADR-0051): it completes the
   * pending refund, audits it with the note as its reason, and publishes `RefundCompleted`, so the order
   * becomes REFUNDED in the background.
   *
   * Its stock comes back apart, with `POST /v1/admin/orders/{orderId}/restocks`: Payments never knows the lines of
   * the order (ADR-0142).
   *
   * @throws ManualPaymentsDisabledError; NotFoundError; VersionConflictError; InvalidStateTransitionError unless
   *   it is a manual payment with a pending refund.
   */
  async registerManualRefund(
    paymentId: PaymentId,
    input: {
      reference: string;
      note: string | null;
      version: number;
      registeredBy: StaffId;
    },
  ): Promise<void> {
    await this.assertManualPaymentsEnabled();
    return this.transactions.run(async () => {
      const payment = await this.payments.lock(paymentId);
      if (payment === null) throw new NotFoundError('Payment', paymentId);
      assertVersion(payment.version, input.version);
      const before = payment.status;
      const now = this.clock.now();
      const refund = payment.completeManualRefund({
        reference: input.reference,
        note: input.note,
        registeredBy: input.registeredBy,
        now,
      });
      await this.payments.save(payment, now);
      await this.audit.record({
        action: 'payments.manual-refund',
        resource: { type: 'payment', id: payment.id },
        changes: changesBetween({ status: before }, { status: payment.status }),
        ...(input.note === null ? {} : { reason: input.note }),
      });
      const completed: RefundCompleted = {
        ...eventMetadata('RefundCompleted', now),
        refundId: refund.id,
        paymentId: payment.id,
        orderId: payment.orderId,
        amount: refund.amount,
      };
      this.events.publish(completed);
    });
  }

  /** The payments of these orders, by order; an order without one is left out. */
  paymentsOf(
    orderIds: readonly string[],
  ): Promise<ReadonlyMap<OrderId, PaymentView>> {
    return this.queries.paymentsOf(orderIds as readonly OrderId[]);
  }

  /** The payments captured and the refunds completed from `from` to `to`, excluded, for the cash closing (ADR-0171). */
  movementsBetween(from: Date, to: Date): Promise<PaymentMovements> {
    return this.queries.movementsBetween(from, to);
  }

  private async started(
    payment: Payment,
    started: boolean,
  ): Promise<PaymentStart> {
    const view = (await this.queries.paymentsOf([payment.orderId])).get(
      payment.orderId,
    );
    // The payment was just read or written in this transaction.
    if (view === undefined) throw new Error(`Payment ${payment.id} vanished`);
    return {
      payment: view,
      action: {
        type: 'PAY_IN_STORE',
        orderCode: payment.snapshot.orderCode,
        amount: payment.amount,
        instructions: PAY_IN_STORE_INSTRUCTIONS,
      },
      started,
    };
  }
}

function orderIdOf(order: PaymentRequest): OrderId {
  return toId<'Order'>(order.orderId);
}

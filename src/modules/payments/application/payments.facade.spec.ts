import {
  type AuditEntry,
  type AuditTrail,
  type DomainEvent,
  type DomainEventPublisher,
  InvalidStateTransitionError,
  Money,
  newId,
  NotFoundError,
  toId,
  type TransactionManager,
  VersionConflictError,
} from '../../../shared-kernel/index.js';
import {
  type OrderId,
  Payment,
  type PaymentProvider,
} from '../domain/payment.js';
import {
  ManualPaymentsDisabledError,
  ProviderNotEnabledError,
} from '../domain/payment-errors.js';
import { PaymentSettings } from '../domain/payment-settings.js';
import type { PaymentSettingsRepository } from '../domain/payment-settings.repository.js';
import { PaymentRepository } from '../domain/payment.repository.js';
import { type PaymentRequest, PaymentsFacade } from './payments.facade.js';
import type { PaymentsQueries, PaymentView } from './payments.queries.js';

// Test doubles of the unit tests of Payments' facade.

const NOW = new Date('2026-10-01T12:00:00.000Z');
const staff = newId<'User'>();

/** Payments in memory: `inserted` and `saved` keep what was written. */
class InMemoryPayments extends PaymentRepository {
  readonly inserted: Payment[] = [];
  readonly saved: Payment[] = [];

  constructor(private readonly existing: Payment | null = null) {
    super();
  }

  findByOrder(): Promise<Payment | null> {
    return Promise.resolve(
      this.existing === null ? null : Payment.restore(this.existing.snapshot),
    );
  }

  lock(id: string): Promise<Payment | null> {
    return id === this.existing?.id
      ? this.findByOrder()
      : Promise.resolve(null);
  }

  insert(payment: Payment, now: Date): Promise<void> {
    expect(now).toBe(NOW);
    this.inserted.push(payment);
    return Promise.resolve();
  }

  save(payment: Payment, now: Date): Promise<void> {
    expect(now).toBe(NOW);
    this.saved.push(payment);
    return Promise.resolve();
  }
}

const order: PaymentRequest = {
  orderId: newId<'Order'>(),
  orderCode: 'K7M4Q9XA',
  amount: Money.of(19_900, 'MXN'),
};

function existing(provider: PaymentProvider, captured = false): Payment {
  const payment = Payment.start({
    id: newId<'Payment'>(),
    orderId: order.orderId as OrderId,
    orderCode: order.orderCode,
    provider,
    amount: order.amount,
    now: NOW,
  });
  if (captured) {
    payment.captureManually({
      reference: 'Ticket 1',
      note: null,
      method: null,
      registeredBy: staff,
      now: NOW,
    });
  }
  return Payment.restore(payment.snapshot);
}

function setUp(options: { existing?: Payment; manual?: boolean } = {}) {
  const payments = new InMemoryPayments(options.existing ?? null);
  const views: OrderId[][] = [];
  const queries = {
    paymentsOf: (ids: readonly OrderId[]) => {
      views.push([...ids]);
      const payment =
        [...payments.inserted, ...payments.saved].at(-1) ?? options.existing;
      return Promise.resolve(
        new Map(
          payment === undefined
            ? []
            : [[payment.orderId, { id: payment.id } as unknown as PaymentView]],
        ),
      );
    },
  } as unknown as PaymentsQueries;
  const published: DomainEvent[] = [];
  const events = {
    publish: (...all: DomainEvent[]) => published.push(...all),
  } as unknown as DomainEventPublisher;
  const audited: AuditEntry[] = [];
  const audit = {
    record: (entry: AuditEntry) => {
      audited.push(entry);
      return Promise.resolve();
    },
  } as unknown as AuditTrail;
  const inline = {
    run: <T>(work: () => Promise<T>) => work(),
  } as unknown as TransactionManager;
  const settings = { manual: options.manual ?? true, reads: 0 };
  const facade = new PaymentsFacade(
    payments,
    queries,
    events,
    audit,
    inline,
    { now: () => NOW },
    {
      find: () => {
        settings.reads += 1;
        return Promise.resolve(
          PaymentSettings.restore({
            id: toId<'PaymentSettings'>(newId()),
            manualPaymentsEnabled: settings.manual,
            version: 1,
          }),
        );
      },
    } as unknown as PaymentSettingsRepository,
  );
  return { facade, payments, published, audited, views, settings };
}

describe('PaymentsFacade: starting a payment (UC-PAY-01)', () => {
  it('enables the manual method only while a superadmin keeps it on, and PayPal never (BR-PAY-13)', async () => {
    const paypal = setUp();

    await expect(
      setUp().facade.assertProviderEnabled('MANUAL'),
    ).resolves.toBeUndefined();
    await expect(
      setUp({ manual: false }).facade.assertProviderEnabled('MANUAL'),
    ).rejects.toThrow(new ProviderNotEnabledError('MANUAL'));
    await expect(paypal.facade.assertProviderEnabled('PAYPAL')).rejects.toThrow(
      new ProviderNotEnabledError('PAYPAL'),
    );
    expect(paypal.settings.reads).toBe(0);
  });

  it('reads the settings on every call, so a change counts at once in every instance (ADR-0162)', async () => {
    const { facade, settings } = setUp();

    expect(await facade.manualPaymentsEnabled()).toBe(true);
    settings.manual = false;
    expect(await facade.manualPaymentsEnabled()).toBe(false);
    await expect(facade.assertManualPaymentsEnabled()).rejects.toThrow(
      ManualPaymentsDisabledError,
    );
    settings.manual = true;
    await expect(facade.assertManualPaymentsEnabled()).resolves.toBeUndefined();
    expect(settings.reads).toBe(4);
  });

  it('starts a payment for the total of the order and tells to pay in the store', async () => {
    const { facade, payments, views } = setUp();

    const start = await facade.start(order, 'MANUAL');

    expect(payments.inserted).toHaveLength(1);
    expect(payments.inserted[0].snapshot).toMatchObject({
      orderId: order.orderId,
      orderCode: 'K7M4Q9XA',
      provider: 'MANUAL',
      status: 'PENDING',
      amount: order.amount,
    });
    expect(start).toEqual({
      payment: { id: payments.inserted[0].id },
      action: {
        type: 'PAY_IN_STORE',
        orderCode: 'K7M4Q9XA',
        amount: order.amount,
        instructions: 'Presenta este código en la tienda para pagar.',
      },
      started: true,
    });
    expect(views).toEqual([[order.orderId]]);
  });

  it('answers the payment already started with the same provider, writing nothing', async () => {
    const payment = existing('MANUAL');
    const { facade, payments } = setUp({ existing: payment });

    const start = await facade.start(order, 'MANUAL');

    expect(start.started).toBe(false);
    expect(start.payment).toEqual({ id: payment.id });
    expect([payments.inserted, payments.saved]).toEqual([[], []]);
  });

  it('answers 409 for a payment with another provider or no longer pending', async () => {
    const other = setUp({ existing: existing('PAYPAL') });
    const captured = setUp({ existing: existing('MANUAL', true) });

    await expect(other.facade.start(order, 'MANUAL')).rejects.toThrow(
      new InvalidStateTransitionError('PENDING', 'start a MANUAL payment'),
    );
    await expect(captured.facade.start(order, 'MANUAL')).rejects.toThrow(
      new InvalidStateTransitionError('CAPTURED', 'start a MANUAL payment'),
    );
  });

  it('rejects a provider that is not enabled before reading anything', async () => {
    const { facade, views } = setUp({ manual: false });

    await expect(facade.start(order, 'MANUAL')).rejects.toThrow(
      ProviderNotEnabledError,
    );
    expect(views).toEqual([]);
  });
});

describe('PaymentsFacade: a payment made in the store (UC-PAY-02)', () => {
  const capture = (facade: PaymentsFacade, note: string | null = 'Efectivo') =>
    facade.captureManually(order, {
      reference: 'Ticket 00452',
      method: 'CASH',
      note,
      registeredBy: staff,
    });

  it('creates and captures the payment when the customer never started it, audits it and publishes PaymentCaptured', async () => {
    const { facade, payments, published, audited } = setUp();

    await capture(facade);

    const [payment] = payments.inserted;
    expect(payment.snapshot).toMatchObject({
      status: 'CAPTURED',
      capturedAt: NOW,
    });
    expect(
      payment.newAttempts.map(({ status, note }) => ({ status, note })),
    ).toEqual([
      { status: 'PENDING', note: null },
      { status: 'CAPTURED', note: 'Efectivo' },
    ]);
    expect(audited).toEqual([
      {
        action: 'payments.manual-capture',
        resource: { type: 'payment', id: payment.id },
        changes: {
          status: { from: 'PENDING', to: 'CAPTURED' },
          method: { from: null, to: 'CASH' },
        },
        reason: 'Efectivo',
      },
    ]);
    expect(published).toEqual([
      {
        eventId: expect.any(String),
        eventType: 'PaymentCaptured',
        occurredAt: NOW,
        paymentId: payment.id,
        orderId: order.orderId,
        amount: order.amount,
      },
    ]);
  });

  it('captures the payment the customer started, and audits without a note', async () => {
    const { facade, payments, audited } = setUp({
      existing: existing('MANUAL'),
    });

    await capture(facade, null);

    expect(payments.inserted).toEqual([]);
    expect(
      payments.saved[0].newAttempts.map(({ status, note }) => ({
        status,
        note,
      })),
    ).toEqual([{ status: 'CAPTURED', note: null }]);
    expect(audited[0]).not.toHaveProperty('reason');
  });

  it('answers 403 when manual payments are off, and 409 for a payment already captured, publishing nothing', async () => {
    const off = setUp({ manual: false });
    const captured = setUp({ existing: existing('MANUAL', true) });

    await expect(capture(off.facade)).rejects.toThrow(
      ManualPaymentsDisabledError,
    );
    await expect(off.facade.assertManualPaymentsEnabled()).rejects.toThrow(
      ManualPaymentsDisabledError,
    );
    await expect(capture(captured.facade)).rejects.toThrow(
      InvalidStateTransitionError,
    );
    for (const { payments, published, audited } of [off, captured]) {
      expect([payments.inserted, payments.saved, published, audited]).toEqual([
        [],
        [],
        [],
        [],
      ]);
    }
  });
});

describe('PaymentsFacade: partial payments in the store (ADR-0174)', () => {
  const collect = (facade: PaymentsFacade, amount: number) =>
    facade.collectPartially(order, {
      amount: Money.of(amount, 'MXN'),
      reference: `Abono ${amount}`,
      method: 'CASH',
      note: 'Anticipo',
      registeredBy: staff,
    });

  /** A manual payment with a partial payment of $50.00, as saved. */
  function deposited(): Payment {
    const payment = existing('MANUAL');
    payment.collectManually({
      amount: Money.of(5_000, 'MXN'),
      reference: 'Abono 5000',
      method: 'CASH',
      note: null,
      registeredBy: staff,
      now: NOW,
    });
    return Payment.restore(payment.snapshot);
  }

  it('creates the payment, keeps it pending and audits the partial payment, publishing nothing', async () => {
    const { facade, payments, published, audited } = setUp();

    expect(await collect(facade, 5_000)).toBe(false);

    const [payment] = payments.inserted;
    expect(payment.snapshot).toMatchObject({
      status: 'PENDING',
      capturedAmount: Money.of(5_000, 'MXN'),
    });
    expect(audited).toEqual([
      {
        action: 'payments.partial-payment',
        resource: { type: 'payment', id: payment.id },
        changes: {
          capturedAmount: { from: 0, to: 5_000 },
          method: { from: null, to: 'CASH' },
        },
        reason: 'Anticipo',
      },
    ]);
    expect(published).toEqual([]);
  });

  it('publishes PaymentCaptured for the total with the one that completes it', async () => {
    const { facade, payments, published, audited } = setUp({
      existing: deposited(),
    });

    expect(await collect(facade, 14_900)).toBe(true);

    expect(payments.saved[0].status).toBe('CAPTURED');
    expect(audited[0]?.changes).toEqual({
      status: { from: 'PENDING', to: 'CAPTURED' },
      capturedAmount: { from: 5_000, to: 19_900 },
      method: { from: null, to: 'CASH' },
    });
    expect(published).toEqual([
      expect.objectContaining({
        eventType: 'PaymentCaptured',
        orderId: order.orderId,
        amount: order.amount,
      }),
    ]);
  });

  it('captures the balance when the staff registers the payment after a partial one', async () => {
    const { facade, payments, published } = setUp({ existing: deposited() });

    await facade.captureManually(order, {
      reference: 'Resto',
      method: 'TRANSFER',
      note: null,
      registeredBy: staff,
    });

    expect(payments.saved[0].newAttempts).toEqual([
      expect.objectContaining({
        status: 'CAPTURED',
        amount: Money.of(14_900, 'MXN'),
      }),
    ]);
    expect(published).toHaveLength(1);
  });

  it('answers 403 when manual payments are off, writing nothing', async () => {
    const off = setUp({ manual: false });

    await expect(collect(off.facade, 5_000)).rejects.toThrow(
      ManualPaymentsDisabledError,
    );
    expect([off.payments.inserted, off.audited]).toEqual([[], []]);
  });

  it('keeps the partial payments of a cancelled payment, or starts their refund when asked', async () => {
    const kept = setUp({ existing: deposited() });
    const refunded = setUp({ existing: deposited() });

    await kept.facade.cancelPending(order.orderId, false);
    await refunded.facade.cancelPending(order.orderId, true);

    expect(kept.payments.saved[0].snapshot).toMatchObject({
      status: 'CANCELLED',
      capturedAmount: Money.of(5_000, 'MXN'),
      refunds: [],
    });
    expect(refunded.payments.saved[0].touchedRefunds).toEqual([
      expect.objectContaining({
        status: 'PENDING',
        amount: Money.of(5_000, 'MXN'),
      }),
    ]);
  });

  it('starts no refund of a cancelled payment that collected nothing', async () => {
    const { facade, payments } = setUp({ existing: existing('MANUAL') });

    await facade.cancelPending(order.orderId, true);

    expect(payments.saved[0].snapshot).toMatchObject({
      status: 'CANCELLED',
      refunds: [],
    });
  });
});

describe('PaymentsFacade: refunds (UC-PAY-03 and 06, ADR-0135)', () => {
  /** A captured manual payment with a refund pending, at version 2. */
  function refunding(): Payment {
    const payment = existing('MANUAL', true);
    payment.startRefund(newId<'Refund'>(), NOW);
    return Payment.restore({ ...payment.snapshot, version: 2 });
  }

  it('starts the refund of a captured payment, and saves nothing when it was already started', async () => {
    const first = setUp({ existing: existing('MANUAL', true) });
    const again = setUp({ existing: refunding() });

    await first.facade.startRefund(order.orderId);
    await again.facade.startRefund(order.orderId);

    expect(first.payments.saved[0].touchedRefunds).toEqual([
      expect.objectContaining({ status: 'PENDING', amount: order.amount }),
    ]);
    expect(again.payments.saved).toEqual([]);
  });

  it('fails loudly for an order without a payment to refund', async () => {
    await expect(setUp().facade.startRefund(order.orderId)).rejects.toThrow(
      `Order ${order.orderId} has no payment to refund`,
    );
  });

  it('cancels a pending payment, and leaves any other one as it is', async () => {
    const pending = setUp({ existing: existing('MANUAL') });
    const captured = setUp({ existing: existing('MANUAL', true) });
    const none = setUp();

    for (const { facade } of [pending, captured, none]) {
      await facade.cancelPending(order.orderId);
    }

    expect(pending.payments.saved.map(({ status }) => status)).toEqual([
      'CANCELLED',
    ]);
    expect([captured.payments.saved, none.payments.saved]).toEqual([[], []]);
  });

  const register = (
    facade: PaymentsFacade,
    paymentId: string,
    changes: { version?: number; note?: string | null } = {},
  ) =>
    facade.registerManualRefund(paymentId as never, {
      reference: 'Devolución 00087',
      note: changes.note === undefined ? 'Efectivo' : changes.note,
      version: changes.version ?? 2,
      registeredBy: staff,
    });

  it('completes the pending refund, audits it and publishes RefundCompleted', async () => {
    const payment = refunding();
    const { facade, payments, published, audited } = setUp({
      existing: payment,
    });

    await register(facade, payment.id);

    const [saved] = payments.saved;
    const [refund] = saved.snapshot.refunds;
    expect(saved.status).toBe('REFUNDED');
    expect(refund.note).toBe('Efectivo');
    expect(audited).toEqual([
      {
        action: 'payments.manual-refund',
        resource: { type: 'payment', id: payment.id },
        changes: { status: { from: 'CAPTURED', to: 'REFUNDED' } },
        reason: 'Efectivo',
      },
    ]);
    expect(published).toEqual([
      {
        eventId: expect.any(String),
        eventType: 'RefundCompleted',
        occurredAt: NOW,
        refundId: refund.id,
        paymentId: payment.id,
        orderId: order.orderId,
        amount: order.amount,
      },
    ]);
  });

  it('audits without a note when there is none', async () => {
    const payment = refunding();
    const { facade, audited } = setUp({ existing: payment });

    await register(facade, payment.id, { note: null });

    expect(audited[0]).not.toHaveProperty('reason');
  });

  it('checks that manual payments are on, then the payment, its version and its refund', async () => {
    const payment = refunding();
    const off = setUp({ existing: payment, manual: false });
    const missing = setUp({ existing: payment });
    const outdated = setUp({ existing: payment });
    const noRefund = setUp({ existing: existing('MANUAL', true) });

    await expect(register(off.facade, payment.id)).rejects.toThrow(
      ManualPaymentsDisabledError,
    );
    await expect(register(missing.facade, newId())).rejects.toThrow(
      NotFoundError,
    );
    await expect(
      register(outdated.facade, payment.id, { version: 1 }),
    ).rejects.toThrow(new VersionConflictError(2));
    const captured = noRefund.payments;
    await expect(
      register(noRefund.facade, (await captured.findByOrder())!.id, {
        version: 1,
      }),
    ).rejects.toThrow(InvalidStateTransitionError);
    for (const { payments, published, audited } of [
      off,
      missing,
      outdated,
      noRefund,
    ]) {
      expect([payments.saved, published, audited]).toEqual([[], [], []]);
    }
  });
});

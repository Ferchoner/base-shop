import type {
  Money,
  Page,
  PageRequest,
  SortOrder,
} from '../../../shared-kernel/index.js';
import type {
  OrderId,
  PaymentAttempt,
  PaymentId,
  PaymentMethod,
  PaymentProvider,
  PaymentStatus,
} from '../domain/payment.js';

/** A refund of a payment (ADR-0051); T-190 part b creates them. */
export interface RefundView {
  readonly id: string;
  readonly amount: Money;
  readonly status: 'PENDING' | 'COMPLETED' | 'FAILED';
  readonly providerRefundId: string | null;
  readonly registeredBy: string | null;
  /** The note of the staff on a manual refund (ADR-0163). */
  readonly note: string | null;
  readonly createdAt: Date;
  readonly completedAt: Date | null;
}

/** Money a manual payment collected: all of it at once, or one partial payment (ADR-0174). */
export interface CollectionView {
  readonly amount: Money;
  readonly method: PaymentMethod | null;
  /** The receipt of the store. */
  readonly reference: string | null;
  readonly collectedAt: Date;
}

/** The payment of an order, as the order shows it (API_SPEC.md §8.8 and §8.9). */
export interface PaymentView {
  readonly id: PaymentId;
  readonly orderId: OrderId;
  readonly provider: PaymentProvider;
  readonly status: PaymentStatus;
  readonly amount: Money;
  readonly capturedAmount: Money;
  readonly refundedAmount: Money;
  readonly capturedAt: Date | null;
  /** How the store collected a captured manual payment; `null` otherwise, or when the staff did not say (ADR-0161). */
  readonly method: PaymentMethod | null;
  /** The note of the staff on a captured manual payment; `null` otherwise, or without one (ADR-0163). */
  readonly note: string | null;
  /** What it collected, oldest first: one capture, or its partial payments (ADR-0174). */
  readonly collections: readonly CollectionView[];
  readonly refunds: readonly RefundView[];
}

/** `AdminPayment` of API_SPEC.md §16.3. */
export interface AdminPaymentView extends PaymentView {
  /** The public code of the order, without the dash. */
  readonly orderCode: string;
  readonly providerPaymentId: string | null;
  /** Oldest first. */
  readonly attempts: readonly PaymentAttempt[];
  readonly createdAt: Date;
  readonly updatedAt: Date;
  readonly version: number;
}

export interface PaymentFilter {
  /** Any of these. */
  readonly status?: readonly PaymentStatus[];
  readonly provider?: readonly PaymentProvider[];
  readonly orderId?: OrderId;
  readonly capturedFrom?: Date;
  readonly capturedTo?: Date;
}

export type PaymentSortField = 'createdAt' | 'amount';

/**
 * Money collected in a span of time, as the cash closing counts it (ADR-0171): a payment captured at once, or one
 * partial payment of a manual one (ADR-0174).
 */
export interface CaptureMovement {
  readonly orderId: OrderId;
  readonly provider: PaymentProvider;
  /** How the store collected a manual payment; `null` for a provider, or when the staff did not say. */
  readonly method: PaymentMethod | null;
  readonly amount: Money;
  /** When it was collected: the capture, or the partial payment. */
  readonly capturedAt: Date;
  /** The staff member who registered a manual payment; `null` for a provider. */
  readonly registeredBy: string | null;
}

/** A refund completed in a span of time, with how its payment was collected (ADR-0171). */
export interface RefundMovement {
  readonly orderId: OrderId;
  readonly amount: Money;
  readonly completedAt: Date;
  readonly registeredBy: string | null;
  /** How the store collected the payment it gives back; `null` for a provider, or when the staff did not say. */
  readonly paymentMethod: PaymentMethod | null;
}

/** The money that came in and went out in a span of time, oldest first (ADR-0171). */
export interface PaymentMovements {
  readonly captures: readonly CaptureMovement[];
  readonly refunds: readonly RefundMovement[];
}

/** `PaymentSettings` of API_SPEC.md §16.6 (ADR-0162). */
export interface PaymentSettingsView {
  readonly manualPaymentsEnabled: boolean;
  readonly version: number;
  readonly updatedAt: Date;
}

/**
 * Read models of Payments, straight from its tables. An abstract class rather than an interface, so it can be
 * the dependency injection token without depending on NestJS.
 */
export abstract class PaymentsQueries {
  /** The payments of these orders, by order; an order without one is left out. */
  abstract paymentsOf(
    orderIds: readonly OrderId[],
  ): Promise<ReadonlyMap<OrderId, PaymentView>>;

  abstract findPayment(id: PaymentId): Promise<AdminPaymentView | null>;

  /** Every payment, for the staff; ties are broken by ID. */
  abstract listPayments(
    filter: PaymentFilter,
    sort: readonly SortOrder<PaymentSortField>[],
    page: PageRequest,
  ): Promise<Page<AdminPaymentView>>;

  /**
   * The money collected (captures and partial payments, ADR-0174) and the refunds completed from `from`, included,
   * to `to`, excluded, of every order (ADR-0171). A refund of partial payments collected in more than one way comes
   * once per way.
   */
  abstract movementsBetween(from: Date, to: Date): Promise<PaymentMovements>;

  /** The only row of the settings, which its migration creates (ADR-0162). */
  abstract findSettings(): Promise<PaymentSettingsView>;
}

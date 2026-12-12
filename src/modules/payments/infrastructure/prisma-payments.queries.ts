import { Injectable } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { Prisma } from '../../../platform/persistence/prisma/generated/client.js';
import type { PrismaTransactionAdapter } from '../../../platform/persistence/transactional-plugin.js';
import {
  type Currency,
  Money,
  type Page,
  pageOffset,
  type PageRequest,
  type SortOrder,
  toId,
} from '../../../shared-kernel/index.js';
import {
  type AdminPaymentView,
  type PaymentFilter,
  type PaymentMovements,
  type PaymentSettingsView,
  PaymentsQueries,
  type PaymentSortField,
  type PaymentView,
} from '../application/payments.queries.js';
import type { OrderId, PaymentId, PaymentMethod } from '../domain/payment.js';

const PAYMENT_FIELDS = {
  include: {
    attempts: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
    refunds: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  },
} satisfies Prisma.PaymentDefaultArgs;

type PaymentRow = Prisma.PaymentGetPayload<typeof PAYMENT_FIELDS>;

/** Read models of Payments (DATABASE.md §9), straight from `payments`, `payment_attempts` and `refunds`. */
@Injectable()
export class PrismaPaymentsQueries extends PaymentsQueries {
  constructor(
    private readonly txHost: TransactionHost<PrismaTransactionAdapter>,
  ) {
    super();
  }

  async paymentsOf(
    orderIds: readonly OrderId[],
  ): Promise<ReadonlyMap<OrderId, PaymentView>> {
    if (orderIds.length === 0) return new Map();
    const rows = await this.txHost.tx.payment.findMany({
      ...PAYMENT_FIELDS,
      where: { orderId: { in: [...orderIds] } },
    });
    return new Map(
      rows.map((row) => [toId<'Order'>(row.orderId), toPaymentView(row)]),
    );
  }

  async movementsBetween(from: Date, to: Date): Promise<PaymentMovements> {
    const captured = PAYMENT_FIELDS.include.attempts;
    const [attempts, refunds] = await Promise.all([
      // Each captured attempt is money in: a whole payment, or a partial payment of a manual one (ADR-0174).
      this.txHost.tx.paymentAttempt.findMany({
        where: { status: 'CAPTURED', createdAt: { gte: from, lt: to } },
        include: {
          payment: {
            select: { orderId: true, provider: true, currency: true },
          },
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      this.txHost.tx.refund.findMany({
        where: { status: 'COMPLETED', completedAt: { gte: from, lt: to } },
        include: { payment: { include: { attempts: captured } } },
        orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
      }),
    ]);
    return {
      captures: attempts.map((attempt) => ({
        orderId: toId<'Order'>(attempt.payment.orderId),
        provider: attempt.payment.provider,
        method: attempt.method,
        // A captured attempt always collected some (payment_attempts_amount_check).
        amount: Money.of(attempt.amount!, attempt.payment.currency as Currency),
        capturedAt: attempt.createdAt,
        registeredBy: attempt.registeredBy,
      })),
      refunds: refunds.flatMap((row) =>
        refundByMethod(row.amount, row.payment.attempts).map(
          ({ method, amount }) => ({
            orderId: toId<'Order'>(row.payment.orderId),
            amount: Money.of(amount, row.payment.currency as Currency),
            // The query takes only completed refunds.
            completedAt: row.completedAt!,
            registeredBy: row.registeredBy,
            paymentMethod: method,
          }),
        ),
      ),
    };
  }

  async findSettings(): Promise<PaymentSettingsView> {
    const row = await this.txHost.tx.paymentSettings.findFirst({
      select: { manualPaymentsEnabled: true, version: true, updatedAt: true },
    });
    // Its migration creates the only row, and nothing deletes it.
    if (row === null) throw new Error('payment_settings has no row');
    return row;
  }

  async findPayment(id: PaymentId): Promise<AdminPaymentView | null> {
    const row = await this.txHost.tx.payment.findUnique({
      ...PAYMENT_FIELDS,
      where: { id },
    });
    return row === null ? null : toAdminPaymentView(row);
  }

  async listPayments(
    filter: PaymentFilter,
    sort: readonly SortOrder<PaymentSortField>[],
    page: PageRequest,
  ): Promise<Page<AdminPaymentView>> {
    const where: Prisma.PaymentWhereInput = {
      ...(filter.status === undefined
        ? {}
        : { status: { in: [...filter.status] } }),
      ...(filter.provider === undefined
        ? {}
        : { provider: { in: [...filter.provider] } }),
      ...(filter.orderId === undefined ? {} : { orderId: filter.orderId }),
      ...(filter.capturedFrom === undefined && filter.capturedTo === undefined
        ? {}
        : {
            capturedAt: { gte: filter.capturedFrom, lte: filter.capturedTo },
          }),
    };
    const [rows, totalItems] = await Promise.all([
      this.txHost.tx.payment.findMany({
        ...PAYMENT_FIELDS,
        where,
        orderBy: [
          ...sort.map(({ field, direction }) => ({ [field]: direction })),
          { id: 'asc' as const },
        ],
        skip: pageOffset(page),
        take: page.pageSize,
      }),
      this.txHost.tx.payment.count({ where }),
    ]);
    return { items: rows.map(toAdminPaymentView), totalItems };
  }
}

/**
 * A refund gives back the whole captured amount (BR-PAY-11): split by how its partial payments came in, so each
 * part leaves the drawer it entered (ADR-0174). A payment captured at once has one part.
 */
function refundByMethod(
  amount: number,
  attempts: readonly {
    readonly status: string;
    readonly method: PaymentMethod | null;
    readonly amount: number | null;
  }[],
): { method: PaymentMethod | null; amount: number }[] {
  const parts = new Map<PaymentMethod | null, number>();
  for (const attempt of attempts) {
    if (attempt.status !== 'CAPTURED' || attempt.amount === null) continue;
    parts.set(
      attempt.method,
      (parts.get(attempt.method) ?? 0) + attempt.amount,
    );
  }
  const total = [...parts.values()].reduce((sum, part) => sum + part, 0);
  // Not split when the parts do not add up to the refund, which does not happen.
  if (parts.size <= 1 || total !== amount) {
    return [{ method: capturedAttempt(attempts)?.method ?? null, amount }];
  }
  return [...parts].map(([method, part]) => ({ method, amount: part }));
}

/** The last attempt that captured a payment, or a part of it: its method, note and staff member (ADR-0161). */
function capturedAttempt<Attempt extends { readonly status: string }>(
  attempts: readonly Attempt[],
): Attempt | undefined {
  return attempts.findLast(({ status }) => status === 'CAPTURED');
}

function toPaymentView(row: PaymentRow): PaymentView {
  const money = (amount: number) => Money.of(amount, row.currency as Currency);
  const captured = capturedAttempt(row.attempts);
  return {
    id: toId<'Payment'>(row.id),
    orderId: toId<'Order'>(row.orderId),
    provider: row.provider,
    status: row.status,
    amount: money(row.amount),
    capturedAmount: money(row.capturedAmount),
    refundedAmount: money(row.refundedAmount),
    capturedAt: row.capturedAt,
    method: captured?.method ?? null,
    note: captured?.note ?? null,
    collections: row.attempts.flatMap((attempt) =>
      attempt.status === 'CAPTURED' && attempt.amount !== null
        ? [
            {
              amount: money(attempt.amount),
              method: attempt.method,
              reference: attempt.providerReference,
              collectedAt: attempt.createdAt,
            },
          ]
        : [],
    ),
    refunds: row.refunds.map((refund) => ({
      id: refund.id,
      amount: money(refund.amount),
      status: refund.status,
      providerRefundId: refund.providerRefundId,
      registeredBy: refund.registeredBy,
      note: refund.note,
      createdAt: refund.createdAt,
      completedAt: refund.completedAt,
    })),
  };
}

function toAdminPaymentView(row: PaymentRow): AdminPaymentView {
  return {
    ...toPaymentView(row),
    orderCode: row.orderCode,
    providerPaymentId: row.providerPaymentId,
    attempts: row.attempts.map((attempt) => ({
      status: attempt.status,
      amount:
        attempt.amount === null
          ? null
          : Money.of(attempt.amount, row.currency as Currency),
      providerReference: attempt.providerReference,
      method: attempt.method,
      failureCode: attempt.failureCode,
      registeredBy:
        attempt.registeredBy === null
          ? null
          : toId<'User'>(attempt.registeredBy),
      note: attempt.note,
      createdAt: attempt.createdAt,
    })),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    version: row.version,
  };
}

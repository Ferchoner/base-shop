import { Inject, Injectable } from '@nestjs/common';
import { Clock, TransactionManager } from '../../../shared-kernel/index.js';
import type { Order, OrderId } from '../domain/order.js';
import { OrderRepository } from '../domain/order.repository.js';
import { OrderPayments } from './payment-ports.js';

/** How long a released sale waits for its payment again: the same time as a new reservation (`RESERVATION_TTL`). */
export const SALE_RELEASE_WINDOW_SECONDS = Symbol(
  'SALE_RELEASE_WINDOW_SECONDS',
);

/**
 * The unpaid sales of the store that a work order holds (ADR-0174): while it is open, they wait for their payment
 * with no deadline, so the expiration job leaves them alone (BR-ORD-07); released, they wait again for the time of a
 * new reservation. Work Orders asks for both through the facade of Ordering, in its own transaction.
 */
@Injectable()
export class StoreSaleHolds {
  constructor(
    private readonly orders: OrderRepository,
    private readonly payments: OrderPayments,
    private readonly transactions: TransactionManager,
    private readonly clock: Clock,
    @Inject(SALE_RELEASE_WINDOW_SECONDS)
    private readonly releaseWindowSeconds: number,
  ) {}

  /** Holds each sale that waits for its payment; a paid, expired or cancelled one, or an unknown ID, is left alone. */
  hold(orderIds: readonly OrderId[]): Promise<void> {
    return this.each(orderIds, (order, now) => order.hold(now));
  }

  /**
   * Releases each held sale; one that is not held, or an unknown ID, is left alone. So is one with partial payments,
   * which its own payment holds (ADR-0174).
   */
  async release(orderIds: readonly OrderId[]): Promise<void> {
    const payments = await this.payments.paymentsOf(orderIds);
    const deposits = new Set(
      [...payments]
        .filter(
          ([, payment]) =>
            payment.status === 'PENDING' && !payment.capturedAmount.isZero(),
        )
        .map(([id]) => id),
    );
    return this.each(
      orderIds.filter((id) => !deposits.has(id)),
      (order, now) =>
        order.release(
          new Date(now.getTime() + this.releaseWindowSeconds * 1_000),
        ),
    );
  }

  /** Locks the sales in the order of their IDs, so two callers wait for each other instead of crossing. */
  private each(
    orderIds: readonly OrderId[],
    change: (order: Order, now: Date) => boolean,
  ): Promise<void> {
    return this.transactions.run(async () => {
      const now = this.clock.now();
      for (const id of [...new Set(orderIds)].sort()) {
        const order = await this.orders.lock(id);
        if (order !== null && change(order, now)) {
          await this.orders.save(order, now);
        }
      }
    });
  }
}

import { Injectable } from '@nestjs/common';
import {
  assertVersion,
  AuditTrail,
  changesBetween,
  InvalidStateTransitionError,
  NotFoundError,
  TransactionManager,
} from '../../../shared-kernel/index.js';
import type { UserId, WorkOrderId } from '../domain/work-order.js';
import { WorkOrderRepository } from '../domain/work-order.repository.js';
import { type SalePaymentMethod, StoreSales } from './work-order-ports.js';

/**
 * Collects in one step what a work order still owes (UC-WRK-07, ADR-0174): the payment in the store of every linked
 * sale that waits for its payment, each for its total, with one receipt and one method, all or none. Each sale
 * follows the normal flow of its payment, in the background, as when it is paid alone. The work order does not
 * change; whoever delivers it moves it to DELIVERED afterwards. Audited as `work-orders.sales-payment`, besides the
 * `payments.manual-capture` of each sale.
 */
@Injectable()
export class WorkOrderPayment {
  constructor(
    private readonly workOrders: WorkOrderRepository,
    private readonly sales: StoreSales,
    private readonly transactions: TransactionManager,
    private readonly audit: AuditTrail,
  ) {}

  /**
   * @returns the IDs of the sales it paid, in the order they were linked.
   * @throws ManualPaymentsDisabledError; NotFoundError; VersionConflictError; InvalidStateTransitionError when the
   *   work order was delivered or cancelled, or has no sale that waits for its payment.
   */
  pay(input: {
    id: WorkOrderId;
    staffId: UserId;
    reference: string;
    method: SalePaymentMethod | null;
    note: string | null;
    version: number;
  }): Promise<readonly string[]> {
    return this.transactions.run(async () => {
      // Locked, so its sales do not change while they are paid.
      const workOrder = await this.workOrders.lock(input.id);
      if (workOrder === null) throw new NotFoundError('WorkOrder', input.id);
      assertVersion(workOrder.version, input.version);
      const { status, closedAt, sales: linked } = workOrder.snapshot;
      if (closedAt !== null) {
        throw new InvalidStateTransitionError(status, 'collect its sales');
      }
      const sales = await this.sales.of(linked.map(({ orderId }) => orderId));
      const pending = sales.filter(({ payment }) => payment === 'PENDING');
      if (pending.length === 0) {
        throw new InvalidStateTransitionError(status, 'collect no sale');
      }
      const orderIds = pending.map(({ orderId }) => orderId);
      await this.sales.pay({
        orderIds,
        staffId: input.staffId,
        reference: input.reference,
        method: input.method,
        note: input.note,
      });
      await this.audit.record({
        action: 'work-orders.sales-payment',
        resource: { type: 'work-order', id: input.id },
        changes: changesBetween({ paidSales: [] }, { paidSales: orderIds }),
        ...(input.note === null ? {} : { reason: input.note }),
      });
      return orderIds;
    });
  }
}

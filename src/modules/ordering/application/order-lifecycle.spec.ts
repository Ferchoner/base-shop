import {
  type AuditEntry,
  type AuditTrail,
  type DomainEvent,
  type DomainEventPublisher,
  InvalidStateTransitionError,
  InvalidValueError,
  Money,
  newId,
  NotFoundError,
  type TransactionManager,
  VersionConflictError,
} from '../../../shared-kernel/index.js';
import {
  Order,
  type OrderId,
  type OrderStatus,
  priceLine,
  type ReservationId,
  type WarehouseId,
} from '../domain/order.js';
import { OrderRepository } from '../domain/order.repository.js';
import { RestockNotAllowedError } from '../domain/ordering-errors.js';
import type { PublicCode } from '../domain/public-code.js';
import type { OrderCoupons, OrderStock, StockLine } from './checkout-ports.js';
import type { OrderPayments } from './payment-ports.js';
import type { OrderShipments } from './shipment-ports.js';
import { OrderLifecycle } from './order-lifecycle.use-case.js';

// Test doubles of the unit tests of the life of an order.

const PLACED = new Date('2026-10-01T12:00:00.000Z');
const NOW = new Date('2026-10-01T13:00:00.000Z');
const CAPTURED = new Date('2026-10-01T12:30:00.000Z');
const mxn = (amount: number) => Money.of(amount, 'MXN');
const staff = newId<'User'>();
const [shirt, cap] = [newId<'Variant'>(), newId<'Variant'>()];

/** A saved order of 2 shirts and a cap, $498.00 with shipping, in `status` at version 3. */
function saved(status: OrderStatus, paidAt: Date | null = null): Order {
  const placed = Order.place({
    id: newId<'Order'>(),
    publicCode: 'K7M4Q9XA' as PublicCode,
    buyer: {
      customerId: null,
      contactEmail: 'cliente@example.com',
      privacyNoticeVersion: '2026-09',
    },
    lines: [
      priceLine(
        {
          variantId: shirt,
          sku: 'CAM-M',
          productName: 'Camisa',
          variantOptions: {},
          unitPrice: mxn(10_000),
          quantity: 2,
        },
        1600,
      ),
      priceLine(
        {
          variantId: cap,
          sku: 'GOR-U',
          productName: 'Gorra',
          variantOptions: {},
          unitPrice: mxn(19_900),
          quantity: 1,
        },
        1600,
      ),
    ],
    shipping: {
      cost: mxn(9_900),
      taxAmount: mxn(1_366),
      taxRateBp: 1600,
      deliveryMinBusinessDays: 3,
      deliveryMaxBusinessDays: 7,
    },
    shippingAddress: {
      recipientName: 'María',
      phone: '4431234567',
      street: 'Madero',
      exteriorNumber: '1',
      interiorNumber: null,
      neighborhood: 'Centro',
      postalCode: '58000',
      stateCode: '16',
      stateName: 'Michoacán de Ocampo',
      municipalityCode: '16053',
      municipalityName: 'Morelia',
      city: null,
      references: null,
      country: 'MX',
    },
    reservation: { id: newId<'Reservation'>(), expiresAt: PLACED },
    sourceCartId: newId<'Cart'>(),
    now: PLACED,
  });
  return Order.restore({ ...placed.snapshot, status, paidAt, version: 3 });
}

/** The same order, placed by the staff in the store with its stock from `warehouseId` (ADR-0161). */
function inStore(
  status: OrderStatus,
  warehouseId: WarehouseId,
  paidAt: Date | null = null,
): Order {
  return Order.restore({
    ...saved(status, paidAt).snapshot,
    channel: 'STORE',
    sourceCartId: null,
    placedBy: staff,
    warehouseId,
  });
}

/** The same order, handed over in the store: without an address nor a delivery time (ADR-0161). */
function handedOverInStore(
  status: OrderStatus,
  paidAt: Date | null = null,
): Order {
  return Order.restore({
    ...inStore(status, newId<'Warehouse'>(), paidAt).snapshot,
    fulfillment: 'IN_STORE',
    shippingAddress: null,
    deliveryMinBusinessDays: null,
    deliveryMaxBusinessDays: null,
  });
}

/** The same order, anonymized while it had concluded (ADR-0067). */
function anonymized(status: OrderStatus, paidAt: Date | null = null): Order {
  const order = saved('EXPIRED');
  order.anonymize(null, PLACED);
  return Order.restore({ ...order.snapshot, status, paidAt });
}

/** Orders in memory: `lock` hands a fresh copy, and `saved` keeps what was saved. */
class InMemoryOrders extends OrderRepository {
  readonly saved: Order[] = [];
  private readonly orders = new Map<OrderId, Order>();

  constructor(...orders: Order[]) {
    super();
    for (const order of orders) this.orders.set(order.id, order);
  }

  usedCoupon(): Promise<boolean> {
    throw new Error('Only placing an order asks the uses of a coupon');
  }

  insert(): Promise<boolean> {
    throw new Error('The life of an order never places one');
  }

  lock(id: OrderId): Promise<Order | null> {
    const order = this.orders.get(id);
    return Promise.resolve(
      order === undefined ? null : Order.restore(order.snapshot),
    );
  }

  lockByPublicCode(): Promise<Order | null> {
    throw new Error('The life of an order finds it by its ID');
  }

  dueForBlocking(): Promise<OrderId[]> {
    throw new Error('This test never blocks orders');
  }

  dueForAnonymization(): Promise<OrderId[]> {
    throw new Error('This test never anonymizes orders by their date');
  }

  dueForExpiry(): Promise<OrderId[]> {
    throw new Error('The life of an order never looks for due orders');
  }

  lockOf(): Promise<Order[]> {
    throw new Error('The life of an order never anonymizes it');
  }

  save(order: Order, now: Date): Promise<void> {
    expect(now).toBe(NOW);
    this.saved.push(order);
    return Promise.resolve();
  }
}

/** Inventory in memory: `calls` records, in order, what the order asked. */
function fakeStock(
  options: {
    commit?: 'committed' | 'already-committed' | 'not-active';
    available?: boolean;
    /** The shipment of the order was dispatched, though the order is not SHIPPED yet. */
    shipmentLeft?: boolean;
  } = {},
) {
  const calls: string[] = [];
  const restocks: unknown[] = [];
  /** The warehouse each reservation asked for: `null` for any by priority. */
  const reservedIn: (WarehouseId | null | undefined)[] = [];
  const reservation = newId<'Reservation'>() as ReservationId;
  const stock: OrderStock = {
    canFulfill: () => {
      throw new Error('Not used by the life of an order');
    },
    isActiveWarehouse: () => {
      throw new Error('Not used by the life of an order');
    },
    reserve: (_orderId, lines: readonly StockLine[], warehouseId) => {
      calls.push(`reserve ${lines.map((l) => l.quantity).join(',')}`);
      reservedIn.push(warehouseId);
      if (options.available === false) {
        return Promise.reject(new Error('insufficient stock'));
      }
      return Promise.resolve({ id: reservation, expiresAt: NOW });
    },
    reserveIfAvailable: (
      _orderId,
      lines: readonly StockLine[],
      warehouseId,
    ) => {
      calls.push(
        `reserveIfAvailable ${lines.map((l) => l.quantity).join(',')}`,
      );
      reservedIn.push(warehouseId);
      return Promise.resolve(
        options.available === false
          ? null
          : { id: reservation, expiresAt: NOW },
      );
    },
    commit: () => {
      calls.push('commit');
      // A reservation opened again for a late payment is always active.
      const outcome = calls.some((call) => call.startsWith('reserve'))
        ? 'committed'
        : (options.commit ?? 'committed');
      return Promise.resolve(outcome);
    },
    release: () => {
      calls.push('release');
      return Promise.resolve(true);
    },
    expire: () => {
      throw new Error('The life of an order never expires a reservation');
    },
    restock: (input) => {
      const { reasonCode, lines } = input;
      restocks.push(input);
      calls.push(
        `restock ${reasonCode} ${lines.map((l) => `${l.quantity}/${l.sold}`).join(',')}`,
      );
      return Promise.resolve([]);
    },
  };
  return { stock, calls, reservation, restocks, reservedIn };
}

function setUp(
  order: Order,
  options: Parameters<typeof fakeStock>[0] & {
    /** What partial payments collected of its pending payment, in cents (ADR-0174). */
    deposits?: number;
  } = {},
) {
  const orders = new InMemoryOrders(order);
  const { stock, calls, reservation, restocks, reservedIn } =
    fakeStock(options);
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
  const payments = {
    startRefund: () => {
      calls.push('startRefund');
      return Promise.resolve();
    },
    cancelPending: (_: OrderId, refundDeposits: boolean) => {
      calls.push(
        refundDeposits ? 'cancelPending refundDeposits' : 'cancelPending',
      );
      return Promise.resolve();
    },
    paymentsOf: (ids: readonly OrderId[]) =>
      Promise.resolve(
        new Map(
          options.deposits === undefined
            ? []
            : ids.map((id) => [
                id,
                { status: 'PENDING', capturedAmount: mxn(options.deposits!) },
              ]),
        ),
      ),
  } as unknown as OrderPayments;
  const shipments = {
    createFor: () => {
      calls.push('createShipment');
      return Promise.resolve();
    },
    cancel: () => {
      calls.push('cancelShipment');
      return options.shipmentLeft === true
        ? Promise.reject(
            new InvalidStateTransitionError('DISPATCHED', 'cancel'),
          )
        : Promise.resolve();
    },
  } as unknown as OrderShipments;
  const published: DomainEvent[] = [];
  const events = {
    publish: (...batch: DomainEvent[]) => {
      published.push(...batch);
    },
  } as unknown as DomainEventPublisher;
  const coupons: OrderCoupons = {
    release: (promotionId) => {
      calls.push(`releaseCoupon ${promotionId}`);
      return Promise.resolve();
    },
    recount: (promotionId) => {
      calls.push(`recountCoupon ${promotionId}`);
      return Promise.resolve();
    },
  };
  const lifecycle = new OrderLifecycle(
    orders,
    stock,
    coupons,
    payments,
    shipments,
    inline,
    audit,
    events,
    { now: () => NOW },
  );
  return {
    lifecycle,
    orders,
    calls,
    audited,
    reservation,
    restocks,
    published,
    reservedIn,
  };
}

const coupon = newId<'Promotion'>();

/** The order with the coupon `coupon`, or with an automatic promotion. */
const withPromotion = (order: Order, code: string | null = 'HOLA-10') =>
  Order.restore({
    ...order.snapshot,
    promotion: {
      id: code === null ? newId<'Promotion'>() : coupon,
      name: 'Promoción',
      code,
    },
  });

const savedOne = (orders: InMemoryOrders) => {
  expect(orders.saved).toHaveLength(1);
  return orders.saved[0];
};

describe('OrderLifecycle: cancelling (UC-ORD-07)', () => {
  const cancel = (
    lifecycle: OrderLifecycle,
    order: Order,
    changes: { restock?: boolean; version?: number } = {},
  ) =>
    lifecycle.cancel({
      orderId: order.id,
      actorId: staff,
      reason: 'Duplicado',
      restock: changes.restock ?? false,
      version: changes.version ?? 3,
    });

  it('cancels an unpaid order, releases its stock and audits who and why', async () => {
    const order = saved('PENDING_PAYMENT');
    const { lifecycle, orders, calls, audited } = setUp(order);

    await cancel(lifecycle, order);

    expect(savedOne(orders).snapshot).toMatchObject({
      status: 'CANCELLED',
      cancelledAt: NOW,
    });
    expect(savedOne(orders).statusChanges[0]).toMatchObject({
      actorId: staff,
      reason: 'Duplicado',
    });
    expect(calls).toEqual(['release', 'cancelPending']);
    expect(audited).toEqual([
      {
        action: 'orders.cancel',
        resource: { type: 'order', id: order.id },
        changes: { status: { from: 'PENDING_PAYMENT', to: 'CANCELLED' } },
        reason: 'Duplicado',
      },
    ]);
  });

  const cancelledEvent = (orderId: OrderId, refundStarted: boolean) => ({
    eventId: expect.any(String),
    eventType: 'OrderCancelled',
    occurredAt: NOW,
    orderId,
    refundStarted,
  });

  it('asks whether the partial payments of an unpaid sale go back, and changes nothing without the answer (ADR-0174)', async () => {
    const order = saved('PENDING_PAYMENT');
    const { lifecycle, orders, calls } = setUp(order, { deposits: 5_000 });

    await expect(cancel(lifecycle, order)).rejects.toThrow(InvalidValueError);

    expect(orders.saved).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('keeps the partial payments of a cancelled sale, concluded at once, when the staff says so (ADR-0174)', async () => {
    const order = saved('PENDING_PAYMENT');
    const { lifecycle, orders, calls, audited, published } = setUp(order, {
      deposits: 5_000,
    });

    await lifecycle.cancel({
      orderId: order.id,
      actorId: staff,
      reason: 'Ya no lo quiso',
      restock: false,
      refundDeposits: false,
      version: 3,
    });

    expect(savedOne(orders).snapshot).toMatchObject({
      status: 'CANCELLED',
      concludedAt: NOW,
    });
    expect(calls).toEqual(['release', 'cancelPending']);
    expect(audited[0]?.changes).toEqual({
      status: { from: 'PENDING_PAYMENT', to: 'CANCELLED' },
      refundDeposits: { from: null, to: false },
    });
    expect(published).toEqual([cancelledEvent(order.id, false)]);
  });

  it('gives back the partial payments of a cancelled sale, which waits for the refund like a paid one (ADR-0174)', async () => {
    const order = saved('PENDING_PAYMENT');
    const { lifecycle, orders, calls, published } = setUp(order, {
      deposits: 5_000,
    });

    await lifecycle.cancel({
      orderId: order.id,
      actorId: staff,
      reason: 'Ya no lo quiso',
      restock: false,
      refundDeposits: true,
      version: 3,
    });

    const cancelled = savedOne(orders);
    expect(cancelled.snapshot).toMatchObject({
      status: 'CANCELLED',
      concludedAt: null,
    });
    expect(cancelled.awaitsRefund).toBe(true);
    expect(calls).toEqual(['release', 'cancelPending refundDeposits']);
    expect(published).toEqual([cancelledEvent(order.id, true)]);

    const refunded = new Date('2026-10-01T14:00:00.000Z');
    const refund = setUp(cancelled);
    expect(
      await refund.lifecycle.recordRefund({
        orderId: order.id,
        completedAt: refunded,
      }),
    ).toBe('refunded');
    expect(savedOne(refund.orders).snapshot).toMatchObject({
      status: 'REFUNDED',
      concludedAt: refunded,
    });
  });

  it('gives back the use of the coupon of a cancelled order, paid or not, never of an automatic promotion (ADR-0168)', async () => {
    for (const [order, expected] of [
      [
        withPromotion(saved('PENDING_PAYMENT')),
        ['release', 'cancelPending', `releaseCoupon ${coupon}`],
      ],
      [
        withPromotion(saved('PAID', CAPTURED)),
        ['cancelShipment', 'startRefund', `releaseCoupon ${coupon}`],
      ],
      [
        withPromotion(saved('PENDING_PAYMENT'), null),
        ['release', 'cancelPending'],
      ],
    ] as const) {
      const { lifecycle, calls } = setUp(order);

      await cancel(lifecycle, order);

      expect(calls).toEqual(expected);
    }
  });

  it('rejects an outdated version, a restock of an unpaid order and an order that cannot be cancelled, changing nothing', async () => {
    const pending = saved('PENDING_PAYMENT');
    const shipped = saved('SHIPPED', CAPTURED);
    const first = setUp(pending);
    const second = setUp(pending);
    const third = setUp(shipped);

    await expect(
      cancel(first.lifecycle, pending, { version: 2 }),
    ).rejects.toThrow(new VersionConflictError(3));
    await expect(
      cancel(second.lifecycle, pending, { restock: true }),
    ).rejects.toThrow(RestockNotAllowedError.notPaid('PENDING_PAYMENT'));
    await expect(cancel(third.lifecycle, shipped)).rejects.toThrow(
      new InvalidStateTransitionError('SHIPPED', 'cancel'),
    );
    for (const { orders, calls, audited } of [first, second, third]) {
      expect([orders.saved, calls, audited]).toEqual([[], [], []]);
    }
  });

  it('cancels a paid order and starts its refund in the same operation, without touching the stock (UC-PAY-03)', async () => {
    for (const status of ['PAID', 'AWAITING_MANUAL_FULFILLMENT'] as const) {
      const order = saved(status, CAPTURED);
      const { lifecycle, orders, calls, audited } = setUp(order);

      await cancel(lifecycle, order);

      expect(calls).toEqual(['cancelShipment', 'startRefund']);
      expect(savedOne(orders).snapshot).toMatchObject({
        status: 'CANCELLED',
        paidAt: CAPTURED,
      });
      expect(audited[0].changes).toEqual({
        status: { from: status, to: 'CANCELLED' },
      });
    }
  });

  it('cancels nothing when the shipment of a paid order left, though the order is not SHIPPED yet (ADR-0140)', async () => {
    const order = saved('PAID', CAPTURED);
    const { lifecycle, orders, calls, audited } = setUp(order, {
      shipmentLeft: true,
    });

    await expect(cancel(lifecycle, order)).rejects.toThrow(
      new InvalidStateTransitionError('DISPATCHED', 'cancel'),
    );
    expect([orders.saved, audited, calls]).toEqual([
      [],
      [],
      ['cancelShipment'],
    ]);
  });

  it('cancels a paid order and restocks every line in full in the same operation, audited apart (ADR-0142)', async () => {
    const order = saved('PAID', CAPTURED);
    const { lifecycle, calls, audited, restocks } = setUp(order);

    await cancel(lifecycle, order, { restock: true });

    expect(restocks).toEqual([
      expect.objectContaining({
        orderId: order.id,
        reasonCode: 'ORDER_CANCELLED',
        note: 'Duplicado',
        actorId: staff,
      }),
    ]);

    expect(calls).toEqual([
      'cancelShipment',
      'startRefund',
      `restock ORDER_CANCELLED ${order.snapshot.lines.map((l) => `${l.quantity}/${l.quantity}`).join(',')}`,
    ]);
    expect(audited.map(({ action }) => action)).toEqual([
      'orders.cancel',
      'orders.restock',
    ]);
    expect(audited[1]).toEqual({
      action: 'orders.restock',
      resource: { type: 'order', id: order.id },
      changes: {
        reasonCode: { from: null, to: 'ORDER_CANCELLED' },
        lines: {
          from: null,
          to: order.snapshot.lines.map(({ id, quantity }) => ({
            orderLineId: id,
            quantity,
          })),
        },
      },
      reason: 'Duplicado',
    });
  });

  it('cancels without restocking unless asked', async () => {
    const order = saved('PAID', CAPTURED);
    const { lifecycle, calls, audited } = setUp(order);

    await cancel(lifecycle, order);

    expect(calls).toEqual(['cancelShipment', 'startRefund']);
    expect(audited.map(({ action }) => action)).toEqual(['orders.cancel']);
  });

  it('answers 404 for an order that does not exist', async () => {
    const { lifecycle } = setUp(saved('PENDING_PAYMENT'));

    await expect(
      lifecycle.cancel({
        orderId: newId<'Order'>(),
        actorId: staff,
        reason: 'Duplicado',
        restock: false,
        version: 1,
      }),
    ).rejects.toThrow(NotFoundError);
  });
});

describe('OrderLifecycle: retrying the fulfillment (UC-ORD-08)', () => {
  it('reserves and confirms every line again, and the order is paid', async () => {
    const order = saved('AWAITING_MANUAL_FULFILLMENT', CAPTURED);
    const { lifecycle, orders, calls, audited, reservation } = setUp(order);

    await lifecycle.retryFulfillment({
      orderId: order.id,
      actorId: staff,
      version: 3,
    });

    expect(calls).toEqual(['reserve 2,1', 'commit', 'createShipment']);
    expect(savedOne(orders).snapshot).toMatchObject({
      status: 'PAID',
      paidAt: CAPTURED,
      reservationId: reservation,
    });
    expect(audited).toEqual([
      {
        action: 'orders.retry-fulfillment',
        resource: { type: 'order', id: order.id },
        changes: {
          status: { from: 'AWAITING_MANUAL_FULFILLMENT', to: 'PAID' },
        },
      },
    ]);
  });

  it('reserves a store order again only in its warehouse, and any other by priority (ADR-0161)', async () => {
    const warehouseId = newId<'Warehouse'>();
    for (const [order, expected] of [
      [
        inStore('AWAITING_MANUAL_FULFILLMENT', warehouseId, CAPTURED),
        warehouseId,
      ],
      [saved('AWAITING_MANUAL_FULFILLMENT', CAPTURED), null],
    ] as const) {
      const { lifecycle, reservedIn } = setUp(order);

      await lifecycle.retryFulfillment({
        orderId: order.id,
        actorId: staff,
        version: 3,
      });

      expect(reservedIn).toEqual([expected]);
    }
  });

  it('checks the status and the version before reserving', async () => {
    const pending = saved('PENDING_PAYMENT');
    const waiting = saved('AWAITING_MANUAL_FULFILLMENT', CAPTURED);
    const wrongStatus = setUp(pending);
    const outdated = setUp(waiting);

    await expect(
      wrongStatus.lifecycle.retryFulfillment({
        orderId: pending.id,
        actorId: staff,
        version: 3,
      }),
    ).rejects.toThrow(
      new InvalidStateTransitionError('PENDING_PAYMENT', 'retry fulfillment'),
    );
    await expect(
      outdated.lifecycle.retryFulfillment({
        orderId: waiting.id,
        actorId: staff,
        version: 1,
      }),
    ).rejects.toThrow(VersionConflictError);
    expect([wrongStatus.calls, outdated.calls]).toEqual([[], []]);
  });

  it('never retries the fulfillment of an anonymized order, checked before reserving (ADR-0145)', async () => {
    const order = anonymized('AWAITING_MANUAL_FULFILLMENT', CAPTURED);
    const { lifecycle, orders, calls, audited } = setUp(order);

    await expect(
      lifecycle.retryFulfillment({
        orderId: order.id,
        actorId: staff,
        version: 3,
      }),
    ).rejects.toThrow(
      new InvalidStateTransitionError(
        'AWAITING_MANUAL_FULFILLMENT',
        'fulfill an anonymized order',
      ),
    );
    expect([calls, orders.saved, audited]).toEqual([[], [], []]);
  });

  it('saves nothing when the stock is still short', async () => {
    const order = saved('AWAITING_MANUAL_FULFILLMENT', CAPTURED);
    const { lifecycle, orders, audited } = setUp(order, { available: false });

    await expect(
      lifecycle.retryFulfillment({
        orderId: order.id,
        actorId: staff,
        version: 3,
      }),
    ).rejects.toThrow('insufficient stock');
    expect([orders.saved, audited]).toEqual([[], []]);
  });
});

describe('OrderLifecycle: a captured payment (UC-ORD-09)', () => {
  const pay = (lifecycle: OrderLifecycle, order: Order, amount = 49_800) =>
    lifecycle.recordPayment({
      orderId: order.id,
      amount: mxn(amount),
      capturedAt: CAPTURED,
    });

  it('confirms the reservation of an unpaid order, which is paid when the payment was captured', async () => {
    for (const commit of ['committed', 'already-committed'] as const) {
      const order = saved('PENDING_PAYMENT');
      const { lifecycle, orders, calls } = setUp(order, { commit });

      expect(await pay(lifecycle, order)).toBe('paid');

      expect(calls).toEqual(['commit', 'createShipment']);
      expect(savedOne(orders).snapshot).toMatchObject({
        status: 'PAID',
        paidAt: CAPTURED,
        reservationId: order.snapshot.reservationId,
      });
    }
  });

  it('reserves again when the reservation ended, for an unpaid or an expired order (ADR-0012)', async () => {
    for (const [status, expected] of [
      [
        'PENDING_PAYMENT',
        ['commit', 'reserveIfAvailable 2,1', 'commit', 'createShipment'],
      ],
      ['EXPIRED', ['reserveIfAvailable 2,1', 'commit', 'createShipment']],
    ] as const) {
      const order = saved(status);
      const { lifecycle, orders, calls, reservation } = setUp(order, {
        commit: 'not-active',
      });

      expect(await pay(lifecycle, order)).toBe('paid');

      expect(calls).toEqual(expected);
      expect(savedOne(orders).snapshot).toMatchObject({
        status: 'PAID',
        reservationId: reservation,
      });
    }
  });

  it('counts the use of the coupon of a late payment again, also when it waits for stock (ADR-0168)', async () => {
    for (const [available, expected] of [
      [
        true,
        [
          'reserveIfAvailable 2,1',
          'commit',
          `recountCoupon ${coupon}`,
          'createShipment',
        ],
      ],
      [false, ['reserveIfAvailable 2,1', `recountCoupon ${coupon}`]],
    ] as const) {
      const order = withPromotion(saved('EXPIRED'));
      const { lifecycle, calls } = setUp(order, { available });

      await pay(lifecycle, order);

      expect(calls).toEqual(expected);
    }
  });

  it('counts no use again for a payment in time, nor for a late one of an automatic promotion', async () => {
    for (const order of [
      withPromotion(saved('PENDING_PAYMENT')),
      withPromotion(saved('EXPIRED'), null),
    ]) {
      const { lifecycle, calls } = setUp(order);

      expect(await pay(lifecycle, order)).toBe('paid');

      expect(calls.filter((call) => call.includes('Coupon'))).toEqual([]);
    }
  });

  it('reserves a late payment of a store order again only in its warehouse (ADR-0161)', async () => {
    const warehouseId = newId<'Warehouse'>();
    for (const [order, expected] of [
      [inStore('EXPIRED', warehouseId), warehouseId],
      [saved('EXPIRED'), null],
    ] as const) {
      const { lifecycle, reservedIn } = setUp(order);

      expect(await pay(lifecycle, order)).toBe('paid');

      expect(reservedIn).toEqual([expected]);
    }
  });

  it('leaves a late payment without stock waiting for the staff (BR-ORD-09)', async () => {
    const order = saved('EXPIRED');
    const { lifecycle, orders, calls } = setUp(order, { available: false });

    expect(await pay(lifecycle, order)).toBe('awaiting-manual-fulfillment');

    expect(calls).toEqual(['reserveIfAvailable 2,1']);
    expect(savedOne(orders).snapshot).toMatchObject({
      status: 'AWAITING_MANUAL_FULFILLMENT',
      paidAt: CAPTURED,
    });
  });

  it('leaves a late payment of an anonymized order waiting for the staff without reserving: it has no address to ship to (ADR-0145)', async () => {
    const order = anonymized('EXPIRED');
    const { lifecycle, orders, calls, published } = setUp(order);

    expect(await pay(lifecycle, order)).toBe('awaiting-manual-fulfillment');

    expect(calls).toEqual([]);
    expect(savedOne(orders).snapshot).toMatchObject({
      status: 'AWAITING_MANUAL_FULFILLMENT',
      paidAt: CAPTURED,
    });
    expect(published).toEqual([]);
  });

  it('keeps the payment of a cancelled order once, without moving it (ADR-0133)', async () => {
    const order = saved('CANCELLED');
    const first = setUp(order);
    const alreadyPaid = saved('CANCELLED', CAPTURED);
    const again = setUp(alreadyPaid);

    expect(await pay(first.lifecycle, order)).toBe('recorded-on-cancelled');
    expect(await pay(again.lifecycle, alreadyPaid)).toBe('already-processed');
    expect(again.orders.saved).toEqual([]);

    expect(savedOne(first.orders).snapshot).toMatchObject({
      status: 'CANCELLED',
      paidAt: CAPTURED,
    });
    expect(first.calls).toEqual(['startRefund']);
  });

  it('changes nothing for an order past payment, a repeated event or another amount (BR-ORD-08)', async () => {
    for (const status of [
      'PAID',
      'AWAITING_MANUAL_FULFILLMENT',
      'SHIPPED',
      'DELIVERED',
      'REFUNDED',
    ] as const) {
      const order = saved(status, CAPTURED);
      const { lifecycle, orders, calls } = setUp(order);

      expect(await pay(lifecycle, order)).toBe('already-processed');
      expect([orders.saved, calls]).toEqual([[], []]);
    }
    const order = saved('PENDING_PAYMENT');
    const { lifecycle, orders, calls } = setUp(order);

    expect(await pay(lifecycle, order, 49_799)).toBe('amount-mismatch');
    expect([orders.saved, calls]).toEqual([[], []]);
  });

  it('answers 404 for an order that does not exist', async () => {
    const { lifecycle } = setUp(saved('PENDING_PAYMENT'));

    await expect(
      lifecycle.recordPayment({
        orderId: newId<'Order'>(),
        amount: mxn(1),
        capturedAt: CAPTURED,
      }),
    ).rejects.toThrow(NotFoundError);
  });
});

describe('OrderLifecycle: a completed refund (ADR-0051, ADR-0135)', () => {
  const REFUNDED = new Date('2026-10-01T14:00:00.000Z');

  it('marks a cancelled order with a payment refunded, when the refund completed', async () => {
    const order = saved('CANCELLED', CAPTURED);
    const { lifecycle, orders } = setUp(order);

    expect(
      await lifecycle.recordRefund({
        orderId: order.id,
        completedAt: REFUNDED,
      }),
    ).toBe('refunded');

    expect(savedOne(orders).snapshot).toMatchObject({
      status: 'REFUNDED',
      refundedAt: REFUNDED,
    });
  });

  it('changes nothing for an order already refunded or one that is not a cancelled one with a payment', async () => {
    for (const [order, outcome] of [
      [saved('REFUNDED', CAPTURED), 'already-processed'],
      // Cancelled unpaid, so concluded then (ADR-0145).
      [
        Order.restore({ ...saved('CANCELLED').snapshot, concludedAt: NOW }),
        'unexpected',
      ],
      [saved('PAID', CAPTURED), 'unexpected'],
    ] as const) {
      const { lifecycle, orders } = setUp(order);

      expect(
        await lifecycle.recordRefund({
          orderId: order.id,
          completedAt: REFUNDED,
        }),
      ).toBe(outcome);
      expect(orders.saved).toEqual([]);
    }
  });

  it('answers 404 for an order that does not exist', async () => {
    const { lifecycle } = setUp(saved('CANCELLED', CAPTURED));

    await expect(
      lifecycle.recordRefund({
        orderId: newId<'Order'>(),
        completedAt: REFUNDED,
      }),
    ).rejects.toThrow(NotFoundError);
  });
});

describe('OrderLifecycle: the progress of its shipment (UC-SHI-05 and 06, ADR-0141)', () => {
  const LEFT = new Date('2026-10-01T15:00:00.000Z');
  const DELIVERED = new Date('2026-10-02T10:00:00.000Z');

  it('marks a paid order shipped when its shipment left, without an actor', async () => {
    const order = saved('PAID', CAPTURED);
    const { lifecycle, orders } = setUp(order);

    expect(
      await lifecycle.recordShipment({ orderId: order.id, dispatchedAt: LEFT }),
    ).toBe('moved');

    const shipped = savedOne(orders);
    expect(shipped.snapshot).toMatchObject({
      status: 'SHIPPED',
      shippedAt: LEFT,
    });
    expect(shipped.statusChanges).toEqual([
      { from: 'PAID', to: 'SHIPPED', actorId: null, reason: null, at: NOW },
    ]);
  });

  it('changes nothing for an order already shipped or delivered, nor for one that is not paid', async () => {
    for (const [order, outcome] of [
      [saved('SHIPPED', CAPTURED), 'already-processed'],
      [saved('DELIVERED', CAPTURED), 'already-processed'],
      [saved('PENDING_PAYMENT'), 'unexpected'],
      [saved('AWAITING_MANUAL_FULFILLMENT', CAPTURED), 'unexpected'],
      [saved('CANCELLED', CAPTURED), 'unexpected'],
    ] as const) {
      const { lifecycle, orders } = setUp(order);

      expect(
        await lifecycle.recordShipment({
          orderId: order.id,
          dispatchedAt: LEFT,
        }),
      ).toBe(outcome);
      expect(orders.saved).toEqual([]);
    }
  });

  it('marks a shipped order delivered when its shipment was', async () => {
    const order = saved('SHIPPED', CAPTURED);
    const { lifecycle, orders } = setUp(order);

    expect(
      await lifecycle.recordDelivery({
        orderId: order.id,
        dispatchedAt: LEFT,
        deliveredAt: DELIVERED,
      }),
    ).toBe('moved');

    const delivered = savedOne(orders);
    expect(delivered.snapshot).toMatchObject({
      status: 'DELIVERED',
      deliveredAt: DELIVERED,
    });
    expect(delivered.statusChanges).toEqual([
      {
        from: 'SHIPPED',
        to: 'DELIVERED',
        actorId: null,
        reason: null,
        at: NOW,
      },
    ]);
  });

  it('marks a paid order shipped first, from when its shipment left, when the event of the dispatch is late or lost', async () => {
    const order = saved('PAID', CAPTURED);
    const { lifecycle, orders } = setUp(order);

    expect(
      await lifecycle.recordDelivery({
        orderId: order.id,
        dispatchedAt: LEFT,
        deliveredAt: DELIVERED,
      }),
    ).toBe('moved');

    const delivered = savedOne(orders);
    expect(delivered.snapshot).toMatchObject({
      status: 'DELIVERED',
      shippedAt: LEFT,
      deliveredAt: DELIVERED,
    });
    expect(delivered.statusChanges.map(({ from, to }) => [from, to])).toEqual([
      ['PAID', 'SHIPPED'],
      ['SHIPPED', 'DELIVERED'],
    ]);
  });

  it('changes nothing for an order already delivered, nor for one that is neither paid nor shipped', async () => {
    for (const [order, outcome] of [
      [saved('DELIVERED', CAPTURED), 'already-processed'],
      [saved('AWAITING_MANUAL_FULFILLMENT', CAPTURED), 'unexpected'],
      [saved('CANCELLED', CAPTURED), 'unexpected'],
      [saved('REFUNDED', CAPTURED), 'unexpected'],
    ] as const) {
      const { lifecycle, orders } = setUp(order);

      expect(
        await lifecycle.recordDelivery({
          orderId: order.id,
          dispatchedAt: LEFT,
          deliveredAt: DELIVERED,
        }),
      ).toBe(outcome);
      expect(orders.saved).toEqual([]);
    }
  });

  it('answers 404 for an order that does not exist', async () => {
    const { lifecycle } = setUp(saved('PAID', CAPTURED));

    await expect(
      lifecycle.recordShipment({
        orderId: newId<'Order'>(),
        dispatchedAt: LEFT,
      }),
    ).rejects.toThrow(NotFoundError);
    await expect(
      lifecycle.recordDelivery({
        orderId: newId<'Order'>(),
        dispatchedAt: LEFT,
        deliveredAt: DELIVERED,
      }),
    ).rejects.toThrow(NotFoundError);
  });
});

describe('OrderLifecycle: a returned shipment (UC-SHI-09, ADR-0145, ADR-0149)', () => {
  const RETURNED = new Date('2026-10-05T10:00:00.000Z');

  it('concludes a shipped order when its shipment came back, which stays SHIPPED, without a change of status', async () => {
    const order = saved('SHIPPED', CAPTURED);
    const { lifecycle, orders } = setUp(order);

    expect(
      await lifecycle.recordReturn({ orderId: order.id, returnedAt: RETURNED }),
    ).toBe(true);

    const returned = savedOne(orders);
    expect(returned.snapshot).toMatchObject({
      status: 'SHIPPED',
      concludedAt: RETURNED,
    });
    expect(returned.statusChanges).toEqual([]);
  });

  it('changes nothing for an order that concluded already, nor for one that is not shipped', async () => {
    const concluded = Order.restore({
      ...saved('SHIPPED', CAPTURED).snapshot,
      concludedAt: NOW,
    });
    for (const order of [concluded, saved('DELIVERED', CAPTURED)]) {
      const { lifecycle, orders } = setUp(order);

      expect(
        await lifecycle.recordReturn({
          orderId: order.id,
          returnedAt: RETURNED,
        }),
      ).toBe(false);
      expect(orders.saved).toEqual([]);
    }
  });

  it('answers 404 for an order that does not exist', async () => {
    const { lifecycle } = setUp(saved('SHIPPED', CAPTURED));

    await expect(
      lifecycle.recordReturn({
        orderId: newId<'Order'>(),
        returnedAt: RETURNED,
      }),
    ).rejects.toThrow(NotFoundError);
  });
});

describe('OrderLifecycle: the events of the order (ADR-0074, ADR-0143)', () => {
  const event = (eventType: string, orderId: OrderId, extra = {}) => ({
    eventId: expect.any(String),
    eventType,
    occurredAt: NOW,
    orderId,
    ...extra,
  });

  const pay = (lifecycle: OrderLifecycle, order: Order, amount?: number) =>
    lifecycle.recordPayment({
      orderId: order.id,
      amount: amount === undefined ? order.grandTotal : mxn(amount),
      capturedAt: CAPTURED,
    });

  it('publishes OrderPaid when a payment, also a late one, or the retried fulfillment leaves the order PAID', async () => {
    const pending = saved('PENDING_PAYMENT');
    const expired = saved('EXPIRED');
    const waiting = saved('AWAITING_MANUAL_FULFILLMENT', CAPTURED);
    const paying = setUp(pending);
    const late = setUp(expired);
    const retried = setUp(waiting);

    expect(await pay(paying.lifecycle, pending)).toBe('paid');
    expect(await pay(late.lifecycle, expired)).toBe('paid');
    await retried.lifecycle.retryFulfillment({
      orderId: waiting.id,
      actorId: staff,
      version: 3,
    });

    expect(paying.published).toEqual([event('OrderPaid', pending.id)]);
    expect(late.published).toEqual([event('OrderPaid', expired.id)]);
    expect(retried.published).toEqual([event('OrderPaid', waiting.id)]);
  });

  it('publishes nothing for a payment that leaves the order waiting for stock, cancelled or as it was (BR-NTF-02)', async () => {
    const short = saved('EXPIRED');
    const cancelled = saved('CANCELLED');
    const paid = saved('PAID', CAPTURED);
    const mismatch = saved('PENDING_PAYMENT');
    const cases = [
      [setUp(short, { available: false }), short, undefined],
      [setUp(cancelled), cancelled, undefined],
      [setUp(paid), paid, undefined],
      [setUp(mismatch), mismatch, 1],
    ] as const;

    for (const [{ lifecycle, published }, order, amount] of cases) {
      await pay(lifecycle, order, amount);

      expect(published).toEqual([]);
    }
  });

  it('publishes OrderCancelled, with whether its refund started (UC-PAY-03)', async () => {
    const unpaid = saved('PENDING_PAYMENT');
    const paid = saved('PAID', CAPTURED);
    const waiting = saved('AWAITING_MANUAL_FULFILLMENT', CAPTURED);
    const cancelled: unknown[] = [];

    for (const order of [unpaid, paid, waiting]) {
      const { lifecycle, published } = setUp(order);
      await lifecycle.cancel({
        orderId: order.id,
        actorId: staff,
        reason: 'Duplicado',
        restock: false,
        version: 3,
      });
      cancelled.push(...published);
    }

    expect(cancelled).toEqual([
      event('OrderCancelled', unpaid.id, { refundStarted: false }),
      event('OrderCancelled', paid.id, { refundStarted: true }),
      event('OrderCancelled', waiting.id, { refundStarted: true }),
    ]);
  });

  it('publishes nothing when the cancellation fails', async () => {
    const shipped = saved('SHIPPED', CAPTURED);
    const { lifecycle, published } = setUp(shipped);

    await expect(
      lifecycle.cancel({
        orderId: shipped.id,
        actorId: staff,
        reason: 'Duplicado',
        restock: false,
        version: 3,
      }),
    ).rejects.toThrow(InvalidStateTransitionError);

    expect(published).toEqual([]);
  });
});

describe('OrderLifecycle: an order handed over in the store (UC-ORD-14, ADR-0161)', () => {
  it('creates no shipment when it is paid, nor when its fulfillment is retried', async () => {
    const pending = handedOverInStore('PENDING_PAYMENT');
    const paying = setUp(pending);

    expect(
      await paying.lifecycle.recordPayment({
        orderId: pending.id,
        amount: pending.grandTotal,
        capturedAt: CAPTURED,
      }),
    ).toBe('paid');
    expect(paying.calls).toEqual(['commit']);

    const waiting = handedOverInStore('AWAITING_MANUAL_FULFILLMENT', CAPTURED);
    const retrying = setUp(waiting);
    await retrying.lifecycle.retryFulfillment({
      orderId: waiting.id,
      actorId: staff,
      version: 3,
    });
    expect(retrying.calls).toEqual(['reserve 2,1', 'commit']);
  });

  it('hands a paid order over, DELIVERED by the staff member, and audits it', async () => {
    const order = handedOverInStore('PAID', CAPTURED);
    const { lifecycle, orders, audited } = setUp(order);

    await lifecycle.handOver({ orderId: order.id, actorId: staff, version: 3 });

    expect(savedOne(orders).snapshot).toMatchObject({
      status: 'DELIVERED',
      deliveredAt: NOW,
      concludedAt: NOW,
    });
    expect(savedOne(orders).statusChanges).toEqual([
      expect.objectContaining({
        from: 'PAID',
        to: 'DELIVERED',
        actorId: staff,
      }),
    ]);
    expect(audited).toEqual([
      {
        action: 'orders.hand-over',
        resource: { type: 'order', id: order.id },
        changes: { status: { from: 'PAID', to: 'DELIVERED' } },
      },
    ]);
  });

  it('checks the version and that the order is there, saving nothing otherwise', async () => {
    const order = handedOverInStore('PAID', CAPTURED);
    const { lifecycle, orders, audited } = setUp(order);

    await expect(
      lifecycle.handOver({ orderId: order.id, actorId: staff, version: 2 }),
    ).rejects.toThrow(VersionConflictError);
    await expect(
      lifecycle.handOver({
        orderId: newId<'Order'>(),
        actorId: staff,
        version: 3,
      }),
    ).rejects.toThrow(NotFoundError);
    expect([orders.saved, audited]).toEqual([[], []]);
  });
});

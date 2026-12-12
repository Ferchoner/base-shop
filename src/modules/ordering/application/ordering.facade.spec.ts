import {
  Money,
  newId,
  type TransactionManager,
} from '../../../shared-kernel/index.js';
import type { PublicCode } from '../domain/public-code.js';
import type { OrderAnonymizations } from './order-anonymizations.use-case.js';
import type { OrderPaymentRequests } from './order-payment-requests.use-case.js';
import { OrderingFacade } from './ordering.facade.js';
import type { OrderingQueries, OrderView } from './ordering.queries.js';
import type { StoreSaleHolds } from './store-sale-holds.use-case.js';
import type { OrderPayments } from './payment-ports.js';

const mxn = (amount: number) => Money.of(amount, 'MXN');
const DUE = new Date('2026-10-02T18:20:00.000Z');

function view(id: string): OrderView {
  return {
    id,
    publicCode: 'K7M4Q9XA' as PublicCode,
    status: 'PENDING_PAYMENT',
    customerId: null,
    contactEmail: 'cliente@example.com',
    totals: {
      subtotal: mxn(30_000),
      taxTotal: mxn(5_504),
      shippingCost: mxn(9_900),
      shippingTaxAmount: mxn(1_366),
      discountTotal: mxn(0),
      grandTotal: mxn(39_900),
    },
    itemCount: 3,
    deliveryMinBusinessDays: 3,
    deliveryMaxBusinessDays: 7,
    placedAt: DUE,
    paymentDueAt: DUE,
    paidAt: null,
    shippedAt: null,
    deliveredAt: null,
    cancelledAt: null,
    expiredAt: null,
    refundedAt: null,
    lines: [
      {
        id: newId(),
        lineNumber: 1,
        sku: 'CAM-M',
        productName: 'Camisa de lino',
        variantOptions: { talla: 'M' },
        unitPrice: mxn(10_000),
        quantity: 3,
        taxRateBp: 1600,
        taxAmount: mxn(4_138),
        lineTotal: mxn(30_000),
      },
    ],
    shippingAddress: {
      recipientName: 'María López',
      phone: '4431234567',
      street: 'Av. Madero',
      exteriorNumber: '123',
      interiorNumber: 'B',
      neighborhood: 'Centro',
      postalCode: '58000',
      stateCode: '16',
      stateName: 'Michoacán de Ocampo',
      municipalityCode: '16053',
      municipalityName: 'Morelia',
      city: 'Morelia',
      references: 'Frente a la catedral',
      country: 'MX',
    },
  } as unknown as OrderView;
}

function facade(
  order: OrderView | null,
  anonymizations = {} as OrderAnonymizations,
) {
  const asked: string[] = [];
  const queries = {
    findAdminOrder: (id: string) => {
      asked.push(id);
      return Promise.resolve(order);
    },
  } as unknown as OrderingQueries;
  return {
    facade: new OrderingFacade(
      queries,
      anonymizations,
      {} as StoreSaleHolds,
      {} as OrderPaymentRequests,
      {} as OrderPayments,
      {} as TransactionManager,
    ),
    asked,
  };
}

describe('OrderingFacade (ADR-0074, ADR-0143)', () => {
  it('reads an order for its emails, with the public code as people see it and the address without the phone', async () => {
    const id = newId();
    const { facade: ordering, asked } = facade(view(id));

    const notice = await ordering.orderNotice(id.toUpperCase());

    expect(asked).toEqual([id]);
    expect(notice).toEqual({
      orderId: id,
      publicCode: 'K7M4-Q9XA',
      contactEmail: 'cliente@example.com',
      lines: [
        {
          productName: 'Camisa de lino',
          variantOptions: { talla: 'M' },
          quantity: 3,
          lineTotal: mxn(30_000),
        },
      ],
      totals: {
        subtotal: mxn(30_000),
        shippingCost: mxn(9_900),
        discountTotal: mxn(0),
        taxTotal: mxn(5_504),
        grandTotal: mxn(39_900),
      },
      promotionName: null,
      shippingAddress: {
        recipientName: 'María López',
        street: 'Av. Madero',
        exteriorNumber: '123',
        interiorNumber: 'B',
        neighborhood: 'Centro',
        postalCode: '58000',
        city: 'Morelia',
        municipalityName: 'Morelia',
        stateName: 'Michoacán de Ocampo',
      },
      paymentDueAt: DUE,
      deliveryMinBusinessDays: 3,
      deliveryMaxBusinessDays: 7,
      placedInStore: false,
      deliveredInStore: false,
    });
  });

  it('tells an order the staff placed in the store, for its emails (ADR-0161)', async () => {
    const id = newId();
    const { facade: ordering } = facade({
      ...view(id),
      channel: 'STORE',
    } as unknown as OrderView);

    expect(await ordering.orderNotice(id)).toMatchObject({
      placedInStore: true,
    });
  });

  it('tells an order handed over in the store, without an address, and gives no email to a buyer who gave none (ADR-0161)', async () => {
    const id = newId();
    const inStore = {
      ...view(id),
      channel: 'STORE',
      fulfillment: 'IN_STORE',
      shippingAddress: null,
      deliveryMinBusinessDays: null,
      deliveryMaxBusinessDays: null,
    };

    expect(
      await facade(inStore as unknown as OrderView).facade.orderNotice(id),
    ).toMatchObject({
      contactEmail: 'cliente@example.com',
      shippingAddress: null,
      deliveryMinBusinessDays: null,
      deliveredInStore: true,
    });
    expect(
      await facade({
        ...inStore,
        contactEmail: null,
      } as unknown as OrderView).facade.orderNotice(id),
    ).toEqual({ orderId: id, publicCode: 'K7M4-Q9XA', contactEmail: null });
  });

  it('answers null for an order that does not exist', async () => {
    expect(await facade(null).facade.orderNotice(newId())).toBeNull();
  });

  it('answers an anonymized order without email nor address, so it gets no email (ADR-0067)', async () => {
    const id = newId();
    const anonymized = {
      ...view(id),
      contactEmail: null,
      anonymizedAt: DUE,
      shippingAddress: {
        recipientName: null,
        phone: null,
        street: null,
        exteriorNumber: null,
        interiorNumber: null,
        neighborhood: null,
        postalCode: '58000',
        stateCode: '16',
        stateName: 'Michoacán de Ocampo',
        municipalityCode: '16053',
        municipalityName: 'Morelia',
        city: null,
        references: null,
        country: 'MX',
      },
    } as unknown as OrderView;

    expect(await facade(anonymized).facade.orderNotice(id)).toEqual({
      orderId: id,
      publicCode: 'K7M4-Q9XA',
      contactEmail: null,
    });
  });
});

describe('OrderingFacade, for Privacy (UC-IAM-19, ADR-0145)', () => {
  it('anonymizes the orders of a buyer, answering how many', async () => {
    const asked: unknown[] = [];
    const anonymizations = {
      anonymize: (input: unknown) => {
        asked.push(input);
        return Promise.resolve(2);
      },
    } as unknown as OrderAnonymizations;
    const input = {
      buyer: { contactEmail: 'cliente@example.com', publicCode: 'K7M4-Q9XA' },
      reason: 'ARCO-2026-0042',
      at: DUE,
    };

    expect(
      await facade(null, anonymizations).facade.anonymizeOrders(input),
    ).toBe(2);
    expect(asked).toEqual([input]);
  });

  it('gives a work order the sales of the store, with whether the store has their money (ADR-0167)', async () => {
    const statuses = [
      ['PENDING_PAYMENT', 'PENDING'],
      ['PAID', 'PAID'],
      ['AWAITING_MANUAL_FULFILLMENT', 'PAID'],
      ['SHIPPED', 'PAID'],
      ['DELIVERED', 'PAID'],
      ['CANCELLED', 'NONE'],
      ['EXPIRED', 'NONE'],
      ['REFUNDED', 'NONE'],
    ] as const;
    const views = statuses.map(([status], index) => ({
      ...view(newId()),
      status,
      orderNumber: index + 1,
      paidAt: status === 'PENDING_PAYMENT' ? null : DUE,
    }));
    const asked: unknown[] = [];
    const ordering = new OrderingFacade(
      {
        storeOrders: (ids: readonly string[]) => {
          asked.push(ids);
          return Promise.resolve(views);
        },
      } as unknown as OrderingQueries,
      {} as OrderAnonymizations,
      {} as StoreSaleHolds,
      {} as OrderPaymentRequests,
      {
        // The unpaid one has a partial payment of $100.00 (ADR-0174).
        paymentsOf: (ids: readonly string[]) => {
          asked.push(ids);
          return Promise.resolve(
            new Map([[views[0].id, { capturedAmount: mxn(10_000) }]]),
          );
        },
      } as unknown as OrderPayments,
      {} as TransactionManager,
    );
    const id = newId();

    const sales = await ordering.storeSales([id.toUpperCase()]);

    expect(asked).toEqual([[id], [views[0].id]]);
    expect(sales.map(({ paidAmount }) => paidAmount.amount)).toEqual([
      10_000, 39_900, 39_900, 39_900, 39_900, 0, 0, 0,
    ]);
    expect(sales.map(({ status, payment }) => [status, payment])).toEqual(
      statuses,
    );
    expect(sales[1]).toEqual({
      orderId: views[1].id,
      publicCode: 'K7M4-Q9XA',
      orderNumber: 2,
      status: 'PAID',
      grandTotal: mxn(39_900),
      placedAt: DUE,
      paidAt: DUE,
      payment: 'PAID',
      paidAmount: mxn(39_900),
    });
    expect(await ordering.storeSales([])).toEqual([]);
    expect(asked).toHaveLength(2);
  });
});

describe('OrderingFacade: the sales of a work order (ADR-0174)', () => {
  it('holds and releases them, and pays each one in a single transaction', async () => {
    const calls: unknown[] = [];
    const holds = {
      hold: (ids: readonly string[]) => {
        calls.push(['hold', ids]);
        return Promise.resolve();
      },
      release: (ids: readonly string[]) => {
        calls.push(['release', ids]);
        return Promise.resolve();
      },
    } as unknown as StoreSaleHolds;
    const payments = {
      captureManually: (input: unknown) => {
        calls.push(['capture', input]);
        return Promise.resolve();
      },
    } as unknown as OrderPaymentRequests;
    const transactions = {
      run: <T>(work: () => Promise<T>) => {
        calls.push('transaction');
        return work();
      },
    } as unknown as TransactionManager;
    const ordering = new OrderingFacade(
      {} as OrderingQueries,
      {} as OrderAnonymizations,
      holds,
      payments,
      {} as OrderPayments,
      transactions,
    );
    const [first, second, staffId] = [newId(), newId(), newId()];

    await ordering.holdStoreSales([first]);
    await ordering.releaseStoreSales([second]);
    await ordering.payStoreSales({
      orderIds: [first, second],
      staffId,
      reference: 'OT-000001',
      method: 'CASH',
      note: null,
    });

    const capture = (orderId: string) => [
      'capture',
      { orderId, staffId, reference: 'OT-000001', method: 'CASH', note: null },
    ];
    expect(calls).toEqual([
      ['hold', [first]],
      ['release', [second]],
      'transaction',
      capture(first),
      capture(second),
    ]);
  });
});

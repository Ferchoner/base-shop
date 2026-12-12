import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import type { AuthenticatedUser } from '../src/platform/auth/authenticated-user.js';
import { DomainEventDispatcher } from '../src/platform/events/domain-event-dispatcher.js';
import { configureHttp } from '../src/platform/http/configure-http.js';
import { PrismaService } from '../src/platform/persistence/prisma.service.js';
import {
  mexicoDateOf,
  newId,
  type PermissionCode,
} from '../src/shared-kernel/index.js';
import {
  signedInAs,
  useTestAuthentication,
} from './support/test-authentication.js';

/** The list and the warehouse their migrations create (ADR-0125, ADR-0127). */
const DEFAULT_LIST = '01a0f4f2-bb5f-770a-a269-105d21861fe0';
const MAIN = '01a0f54d-639d-7173-a3ff-f510cd91429d';
const ORDERS = '/v1/admin/orders';
const WORK_ORDERS = '/v1/admin/work-orders';

const mxn = (amount: number) => ({ amount, currency: 'MXN' });

/** Partial payments of a sale at the counter over HTTP (T-198, ADR-0174). */
describe('Partial payments (e2e, T-198)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication<INestApplication<App>>();
    useTestAuthentication(app);
    configureHttp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  const idle = () => app.get(DomainEventDispatcher).whenIdle();

  afterEach(async () => {
    await idle();
    await prisma.workOrderSale.deleteMany();
    await prisma.workOrderStatusHistory.deleteMany();
    await prisma.workOrder.deleteMany();
    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          { action: { startsWith: 'work-orders.' } },
          { action: { startsWith: 'orders.' } },
          { action: { startsWith: 'payments.' } },
        ],
      },
    });
    await prisma.paymentAttempt.deleteMany();
    await prisma.refund.deleteMany();
    await prisma.payment.deleteMany();
    await prisma.stockMovement.deleteMany();
    await prisma.orderStatusHistory.deleteMany();
    await prisma.orderLine.deleteMany();
    await prisma.order.deleteMany();
    await prisma.reservation.deleteMany();
    await prisma.idempotencyKey.deleteMany();
    await prisma.pricePeriod.deleteMany();
    await prisma.variantPrice.deleteMany();
    await prisma.stockItem.deleteMany();
    await prisma.productVariant.deleteMany();
    await prisma.product.deleteMany();
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => request(app.getHttpServer());

  const staff = (...permissions: PermissionCode[]): AuthenticatedUser => ({
    id: newId(),
    type: 'STAFF',
    permissions,
    mustChangePassword: false,
    sessionId: newId(),
  });
  /** As the seeded Vendedor role, which attends the counter (ADR-0161, ADR-0165). */
  const seller = staff(
    'catalog.read',
    'inventory.read',
    'orders.read',
    'orders.place',
    'work-orders.read',
    'work-orders.manage',
  );
  const cashier = staff('orders.read', 'payments.manage');
  const manager = staff('orders.read', 'orders.manage');
  const owner = staff(
    'orders.read',
    'orders.manage',
    'payments.manage',
    'cash-closings.read',
  );

  /** A published repair at $350.00 a unit, with plenty of units in the main warehouse. */
  async function service(): Promise<string> {
    const productId = newId();
    const variantId = newId();
    await prisma.product.create({
      data: {
        id: productId,
        title: 'Reparación de consola',
        slug: `reparacion-${productId.slice(-12)}`,
        status: 'PUBLISHED',
        publishedAt: new Date(),
        firstPublishedAt: new Date(),
        storeOnly: true,
        variants: {
          create: {
            id: variantId,
            sku: `REP-${variantId.slice(-12)}`.toUpperCase(),
            options: {},
            status: 'ACTIVE',
          },
        },
      },
    });
    await prisma.variantPrice.create({
      data: {
        id: newId(),
        priceListId: DEFAULT_LIST,
        variantId,
        periods: {
          create: {
            id: newId(),
            amount: 35_000,
            effectiveFrom: new Date(Date.now() - 86_400_000),
            createdBy: newId(),
          },
        },
      },
    });
    await prisma.stockItem.create({
      data: { id: newId(), variantId, warehouseId: MAIN, onHand: 100_000 },
    });
    return variantId;
  }

  /** A sale at the counter of one repair, $350.00, waiting for its payment. */
  async function counterSale(variantId: string): Promise<string> {
    const { body } = await http()
      .post(ORDERS)
      .set(signedInAs(seller))
      .set('Idempotency-Key', randomUUID())
      .send({
        lines: [{ variantId, quantity: 1 }],
        warehouseId: MAIN,
        fulfillment: 'IN_STORE',
        expectedTotal: 35_000,
      })
      .expect(201);
    return body.id as string;
  }

  const partial = (
    orderId: string,
    amount: number,
    body: object = {},
    by = cashier,
  ) =>
    http()
      .post(`${ORDERS}/${orderId}/partial-payments`)
      .set(signedInAs(by))
      .set('Idempotency-Key', randomUUID())
      .send({ amount, reference: `Abono ${amount}`, method: 'CASH', ...body });

  const read = async (orderId: string) =>
    (
      await http()
        .get(`${ORDERS}/${orderId}`)
        .set(signedInAs(owner))
        .expect(200)
    ).body;

  /** Cancels the sale at the version it has now, expecting `status`. */
  const cancel = async (
    orderId: string,
    body: object,
    status: number,
    by = owner,
  ) => {
    const { version } = await read(orderId);
    return http()
      .post(`${ORDERS}/${orderId}/cancel`)
      .set(signedInAs(by))
      .send({ reason: 'Ya no lo quiso', version, ...body })
      .expect(status);
  };

  it('keeps the sale waiting with what each partial payment collected, and the one that completes the total pays it', async () => {
    const orderId = await counterSale(await service());

    const { body: first } = await partial(orderId, 10_000, {
      note: 'Anticipo de la reparación',
    }).expect(201);

    expect(first).toMatchObject({
      id: orderId,
      status: 'PENDING_PAYMENT',
      paymentDueAt: null,
      heldAt: expect.any(String),
      payment: {
        status: 'PENDING',
        amount: mxn(35_000),
        capturedAmount: mxn(10_000),
        capturedAt: null,
        collections: [
          {
            amount: mxn(10_000),
            method: 'CASH',
            reference: 'Abono 10000',
            collectedAt: expect.any(String),
          },
        ],
      },
    });
    const over = await partial(orderId, 25_001).expect(400);
    expect(over.body).toMatchObject({
      type: '/problems/validation-error',
      errors: [
        {
          field: 'amount',
          code: 'maxBalance',
          message: 'No puede pasar del saldo: $250.00.',
        },
      ],
    });

    await partial(orderId, 25_000, { method: 'TRANSFER' }).expect(201);
    await idle();

    const paid = await read(orderId);
    expect(paid).toMatchObject({
      status: 'PAID',
      payment: {
        status: 'CAPTURED',
        capturedAmount: mxn(35_000),
        collections: [
          { amount: mxn(10_000), method: 'CASH' },
          { amount: mxn(25_000), method: 'TRANSFER' },
        ],
      },
    });
    await partial(orderId, 100).expect(409);
    expect(
      await prisma.auditLog.findMany({
        where: { action: 'payments.partial-payment' },
        select: { actorId: true, reason: true },
        orderBy: { occurredAt: 'asc' },
      }),
    ).toEqual([
      { actorId: cashier.id, reason: 'Anticipo de la reparación' },
      { actorId: cashier.id, reason: null },
    ]);
    // The cash closing counts each one with how it came in.
    const { body: day } = await http()
      .get(
        `/v1/admin/cash-closings/summary?warehouseId=${MAIN}&date=${mexicoDateOf(new Date())}`,
      )
      .set(signedInAs(owner))
      .expect(200);
    expect(day.payments).toEqual([
      { method: 'CASH', count: 1, amount: mxn(10_000) },
      { method: 'CARD_TERMINAL', count: 0, amount: mxn(0) },
      { method: 'TRANSFER', count: 1, amount: mxn(25_000) },
      { method: null, count: 0, amount: mxn(0) },
    ]);
  });

  it('takes partial payments only of a sale at the counter that waits for its payment, with payments.manage and an Idempotency-Key', async () => {
    const variantId = await service();
    const orderId = await counterSale(variantId);

    await partial(orderId, 10_000, {}, manager).expect(403);
    await http()
      .post(`${ORDERS}/${orderId}/partial-payments`)
      .set(signedInAs(cashier))
      .send({ amount: 10_000, reference: 'Abono' })
      .expect(400);
    for (const amount of [0, -1, 1.5]) {
      await partial(orderId, amount).expect(400);
    }
    await partial(newId(), 10_000).expect(404);
    const cancelled = await counterSale(variantId);
    await cancel(cancelled, {}, 200);
    await partial(cancelled, 10_000).expect(409);
    await http()
      .post(`${ORDERS}/${orderId}/manual-capture`)
      .set(signedInAs(cashier))
      .send({ reference: 'Ticket 1' })
      .expect(200);
    await idle();
    await partial(orderId, 10_000).expect(409);
  });

  it('asks on cancelling a sale with partial payments whether they go back, and keeps them or refunds them', async () => {
    const variantId = await service();
    const kept = await counterSale(variantId);
    const refunded = await counterSale(variantId);
    await partial(kept, 10_000).expect(201);
    await partial(refunded, 5_000).expect(201);

    const missing = await cancel(kept, {}, 400);
    expect(missing.body.errors).toEqual([
      expect.objectContaining({ field: 'refundDeposits', code: 'required' }),
    ]);
    await cancel(kept, { refundDeposits: false }, 403, manager);
    await cancel(kept, { refundDeposits: false }, 200);
    await cancel(refunded, { refundDeposits: true }, 200);

    expect(await read(kept)).toMatchObject({
      status: 'CANCELLED',
      payment: {
        status: 'CANCELLED',
        capturedAmount: mxn(10_000),
        refunds: [],
      },
    });
    const waiting = await read(refunded);
    expect(waiting).toMatchObject({
      status: 'CANCELLED',
      payment: {
        status: 'CANCELLED',
        capturedAmount: mxn(5_000),
        refunds: [{ status: 'PENDING', amount: mxn(5_000) }],
      },
    });
    const { body: payment } = await http()
      .get(`/v1/admin/payments/${waiting.payment.id}`)
      .set(signedInAs(cashier))
      .expect(200);
    await http()
      .post(`/v1/admin/payments/${waiting.payment.id}/refunds/manual`)
      .set(signedInAs(cashier))
      .send({ reference: 'Devolución 1', version: payment.version })
      .expect(200);
    await idle();
    expect(await read(refunded)).toMatchObject({
      status: 'REFUNDED',
      payment: { status: 'REFUNDED', refundedAmount: mxn(5_000) },
    });
    expect(
      await prisma.auditLog.findFirst({
        where: { action: 'orders.cancel', resourceId: kept },
        select: { changes: true },
      }),
    ).toEqual({
      changes: {
        status: { from: 'PENDING_PAYMENT', to: 'CANCELLED' },
        refundDeposits: { from: null, to: false },
      },
    });
  });

  it('counts partial payments in what a work order collected, and keeps the sale held when it is unlinked', async () => {
    const orderId = await counterSale(await service());
    const { body: created } = await http()
      .post(WORK_ORDERS)
      .set(signedInAs(seller))
      .set('Idempotency-Key', randomUUID())
      .send({
        warehouseId: MAIN,
        customerName: 'María López Hernández',
        customerPhone: '4431234567',
        equipmentType: 'Consola',
        reportedFault: 'No lee discos',
      })
      .expect(201);
    const id = created.id as string;
    await http()
      .post(`${WORK_ORDERS}/${id}/sales`)
      .set(signedInAs(seller))
      .send({ orderId, version: 1 })
      .expect(200);
    await partial(orderId, 10_000).expect(201);

    const { body: workOrder } = await http()
      .get(`${WORK_ORDERS}/${id}`)
      .set(signedInAs(seller))
      .expect(200);
    expect(workOrder).toMatchObject({
      sales: [
        {
          orderId,
          paid: false,
          grandTotal: mxn(35_000),
          paidAmount: mxn(10_000),
        },
      ],
      paidTotal: mxn(10_000),
      unpaidTotal: mxn(25_000),
    });
    await http()
      .delete(`${WORK_ORDERS}/${id}/sales/${orderId}?version=2`)
      .set(signedInAs(seller))
      .expect(200);
    expect(await read(orderId)).toMatchObject({
      status: 'PENDING_PAYMENT',
      heldAt: expect.any(String),
      paymentDueAt: null,
    });
  });
});

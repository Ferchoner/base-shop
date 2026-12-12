import {
  InvalidStateTransitionError,
  InvalidValueError,
  Money,
  newId,
} from '../../../shared-kernel/index.js';
import { Payment, type PaymentProvider } from './payment.js';
import { AmountOverBalanceError } from './payment-errors.js';

const STARTED = new Date('2026-10-01T12:00:00.000Z');
const PAID = new Date('2026-10-01T12:30:00.000Z');
const staff = newId<'User'>();

const start = (
  provider: PaymentProvider = 'MANUAL',
  amount = Money.of(19_900, 'MXN'),
) =>
  Payment.start({
    id: newId<'Payment'>(),
    orderId: newId<'Order'>(),
    orderCode: 'K7M4Q9XA',
    provider,
    amount,
    now: STARTED,
  });

describe('Payment (BR-PAY-01 to 03, ADR-0040, ADR-0055)', () => {
  it('starts pending for the total of the order, with its first attempt', () => {
    const payment = start();

    expect(payment.snapshot).toMatchObject({
      orderCode: 'K7M4Q9XA',
      provider: 'MANUAL',
      status: 'PENDING',
      amount: Money.of(19_900, 'MXN'),
      capturedAmount: Money.zero('MXN'),
      refundedAmount: Money.zero('MXN'),
      providerPaymentId: null,
      capturedAt: null,
      version: 1,
    });
    const attempt = {
      status: 'PENDING',
      amount: null,
      providerReference: null,
      method: null,
      failureCode: null,
      registeredBy: null,
      note: null,
      createdAt: STARTED,
    };
    expect(payment.snapshot.attempts).toEqual([attempt]);
    expect(payment.newAttempts).toEqual([attempt]);
  });

  it('needs an amount above zero', () => {
    expect(() => start('MANUAL', Money.zero('MXN'))).toThrow(InvalidValueError);
  });

  it('captures the whole amount when the staff registers a payment made in the store (UC-PAY-02)', () => {
    const payment = start();

    payment.captureManually({
      reference: 'Ticket 00452',
      note: 'Pagó con un billete de 500',
      method: 'CASH',
      registeredBy: staff,
      now: PAID,
    });

    expect(payment.snapshot).toMatchObject({
      status: 'CAPTURED',
      capturedAmount: Money.of(19_900, 'MXN'),
      capturedAt: PAID,
    });
    expect(payment.snapshot.attempts.at(-1)).toEqual({
      status: 'CAPTURED',
      amount: Money.of(19_900, 'MXN'),
      providerReference: 'Ticket 00452',
      method: 'CASH',
      failureCode: null,
      registeredBy: staff,
      note: 'Pagó con un billete de 500',
      createdAt: PAID,
    });
  });

  it('captures by hand only a pending manual payment', () => {
    const captured = start();
    captured.captureManually({
      reference: 'Ticket 1',
      note: null,
      method: null,
      registeredBy: staff,
      now: PAID,
    });

    expect(() =>
      captured.captureManually({
        reference: 'Ticket 2',
        note: null,
        method: null,
        registeredBy: staff,
        now: PAID,
      }),
    ).toThrow(
      new InvalidStateTransitionError(
        'CAPTURED',
        'capture a MANUAL payment by hand',
      ),
    );
    expect(() =>
      start('PAYPAL').captureManually({
        reference: 'Ticket 3',
        note: null,
        method: null,
        registeredBy: staff,
        now: PAID,
      }),
    ).toThrow(
      new InvalidStateTransitionError(
        'PENDING',
        'capture a PAYPAL payment by hand',
      ),
    );
  });

  it('keeps the attempts it was read with, and adds only the new ones', () => {
    const saved = Payment.restore(start().snapshot);

    expect(saved.newAttempts).toEqual([]);
    saved.captureManually({
      reference: 'Ticket 00452',
      note: null,
      method: null,
      registeredBy: staff,
      now: PAID,
    });

    expect(saved.snapshot.attempts).toHaveLength(2);
    expect(saved.newAttempts.map(({ status }) => status)).toEqual(['CAPTURED']);
  });
});

describe('Partial payments of a manual payment (ADR-0174)', () => {
  const LATER = new Date('2026-10-02T12:00:00.000Z');
  const mxn = (amount: number) => Money.of(amount, 'MXN');
  const collect = (payment: Payment, amount: number, now = PAID) =>
    payment.collectManually({
      amount: mxn(amount),
      reference: `Abono ${amount}`,
      note: null,
      method: amount === 5_000 ? 'CASH' : 'TRANSFER',
      registeredBy: staff,
      now,
    });

  it('stays pending while the partial payments do not add up to the total, and keeps each one', () => {
    const payment = start();

    expect(collect(payment, 5_000)).toBe(false);

    expect(payment.snapshot).toMatchObject({
      status: 'PENDING',
      capturedAmount: mxn(5_000),
      capturedAt: null,
    });
    expect(payment.balance).toEqual(mxn(14_900));
    expect(payment.hasPartialPayments).toBe(true);
    expect(payment.newAttempts.at(-1)).toMatchObject({
      status: 'CAPTURED',
      amount: mxn(5_000),
      providerReference: 'Abono 5000',
      method: 'CASH',
    });
  });

  it('is captured by the one that completes the total, or by a capture of the balance', () => {
    const byPart = start();
    collect(byPart, 5_000);
    expect(collect(byPart, 14_900, LATER)).toBe(true);
    expect(byPart.snapshot).toMatchObject({
      status: 'CAPTURED',
      capturedAmount: mxn(19_900),
      capturedAt: LATER,
    });
    expect(byPart.hasPartialPayments).toBe(false);

    const byCapture = start();
    collect(byCapture, 5_000);
    byCapture.captureManually({
      reference: 'Resto',
      note: null,
      method: null,
      registeredBy: staff,
      now: LATER,
    });
    expect(byCapture.snapshot.status).toBe('CAPTURED');
    expect(
      byCapture.snapshot.attempts
        .filter(({ status }) => status === 'CAPTURED')
        .map(({ amount }) => amount),
    ).toEqual([mxn(5_000), mxn(14_900)]);
  });

  it('takes an amount above zero and up to the balance, and only on a pending manual payment', () => {
    const payment = start();
    collect(payment, 5_000);

    expect(() => collect(payment, 0)).toThrow(InvalidValueError);
    expect(() => collect(payment, 14_901)).toThrow(AmountOverBalanceError);
    expect(() => collect(start('PAYPAL'), 5_000)).toThrow(
      InvalidStateTransitionError,
    );
    collect(payment, 14_900);
    expect(() => collect(payment, 1)).toThrow(
      new InvalidStateTransitionError(
        'CAPTURED',
        'capture a MANUAL payment by hand',
      ),
    );
  });

  it('names the balance in the error of an amount over it', () => {
    const payment = start();
    collect(payment, 5_000);

    try {
      collect(payment, 20_000);
      throw new Error('It took an amount over the balance');
    } catch (error) {
      expect(error).toBeInstanceOf(AmountOverBalanceError);
      expect((error as AmountOverBalanceError).details).toEqual({
        errors: [
          {
            field: 'amount',
            code: 'maxBalance',
            message: 'No puede pasar del saldo: $149.00.',
          },
        ],
      });
    }
  });

  it('keeps what was collected when it is cancelled, and refunds it only when asked', () => {
    const payment = start();
    collect(payment, 5_000);
    payment.cancelIfPending();

    expect(payment.snapshot).toMatchObject({
      status: 'CANCELLED',
      capturedAmount: mxn(5_000),
    });
    expect(payment.hasPartialPayments).toBe(true);

    const id = newId<'Refund'>();
    expect(payment.startRefund(id, LATER)).toBe(true);
    expect(payment.snapshot.refunds).toEqual([
      expect.objectContaining({ id, amount: mxn(5_000), status: 'PENDING' }),
    ]);
    const refund = payment.completeManualRefund({
      reference: 'Devolución 1',
      note: null,
      registeredBy: staff,
      now: LATER,
    });
    expect(refund.amount).toEqual(mxn(5_000));
    expect(payment.snapshot).toMatchObject({
      status: 'REFUNDED',
      refundedAmount: mxn(5_000),
    });
  });

  it('does not refund a cancelled payment that collected nothing', () => {
    const payment = start();
    payment.cancelIfPending();

    expect(() => payment.startRefund(newId<'Refund'>(), LATER)).toThrow(
      new InvalidStateTransitionError('CANCELLED', 'start a refund'),
    );
  });
});

describe('Refunds of a payment (UC-PAY-03 and 06, ADR-0051, ADR-0135)', () => {
  const REFUNDED = new Date('2026-10-01T14:00:00.000Z');

  /** A captured manual payment, as saved. */
  function captured(provider: PaymentProvider = 'MANUAL'): Payment {
    const payment = start(provider);
    if (provider === 'MANUAL') {
      payment.captureManually({
        reference: 'Ticket 00452',
        note: null,
        method: null,
        registeredBy: staff,
        now: PAID,
      });
      return Payment.restore(payment.snapshot);
    }
    return Payment.restore({
      ...payment.snapshot,
      status: 'CAPTURED',
      capturedAmount: payment.amount,
    });
  }

  it('cancels a pending payment once, and nothing else', () => {
    const pending = Payment.restore(start().snapshot);
    const paid = captured();

    expect(pending.cancelIfPending()).toBe(true);
    expect(pending.cancelIfPending()).toBe(false);
    expect(paid.cancelIfPending()).toBe(false);

    expect([pending.status, pending.hasChanges]).toEqual(['CANCELLED', true]);
    expect([paid.status, paid.hasChanges]).toEqual(['CAPTURED', false]);
  });

  it('starts the refund of the whole captured amount once (BR-PAY-14)', () => {
    const payment = captured();
    const id = newId<'Refund'>();

    expect(payment.startRefund(id, REFUNDED)).toBe(true);
    expect(payment.startRefund(newId<'Refund'>(), REFUNDED)).toBe(false);

    const refund = {
      id,
      amount: Money.of(19_900, 'MXN'),
      status: 'PENDING',
      providerRefundId: null,
      registeredBy: null,
      note: null,
      createdAt: REFUNDED,
      completedAt: null,
    };
    expect(payment.snapshot.refunds).toEqual([refund]);
    expect(payment.touchedRefunds).toEqual([refund]);
    expect([payment.status, payment.hasChanges]).toEqual(['CAPTURED', true]);
  });

  it('starts a refund only of a captured payment', () => {
    expect(() =>
      Payment.restore(start().snapshot).startRefund(
        newId<'Refund'>(),
        REFUNDED,
      ),
    ).toThrow(new InvalidStateTransitionError('PENDING', 'start a refund'));
  });

  it('completes the pending refund of a manual payment, which is refunded whole', () => {
    const payment = captured();
    const id = newId<'Refund'>();
    payment.startRefund(id, PAID);
    const saved = Payment.restore(payment.snapshot);

    const completed = saved.completeManualRefund({
      reference: 'Devolución 00087',
      note: 'Devuelto en efectivo',
      registeredBy: staff,
      now: REFUNDED,
    });

    expect(completed).toEqual({
      id,
      amount: Money.of(19_900, 'MXN'),
      status: 'COMPLETED',
      providerRefundId: 'Devolución 00087',
      registeredBy: staff,
      note: 'Devuelto en efectivo',
      createdAt: PAID,
      completedAt: REFUNDED,
    });
    expect(saved.snapshot).toMatchObject({
      status: 'REFUNDED',
      refundedAmount: Money.of(19_900, 'MXN'),
      refunds: [completed],
    });
    expect(saved.touchedRefunds).toEqual([completed]);
    expect(saved.startRefund(newId<'Refund'>(), REFUNDED)).toBe(false);
    expect(saved.snapshot.refunds).toEqual([completed]);
  });

  it('registers by hand only the pending refund of a manual payment', () => {
    const withoutRefund = captured();
    const paypal = captured('PAYPAL');
    paypal.startRefund(newId<'Refund'>(), PAID);
    const done = captured();
    done.startRefund(newId<'Refund'>(), PAID);
    done.completeManualRefund({
      reference: 'Devolución 1',
      note: null,
      registeredBy: staff,
      now: REFUNDED,
    });
    const input = {
      reference: 'Devolución 2',
      note: null,
      registeredBy: staff,
      now: REFUNDED,
    };

    expect(() => withoutRefund.completeManualRefund(input)).toThrow(
      new InvalidStateTransitionError(
        'CAPTURED',
        'register the refund of a MANUAL payment by hand',
      ),
    );
    expect(() => paypal.completeManualRefund(input)).toThrow(
      InvalidStateTransitionError,
    );
    expect(() => done.completeManualRefund(input)).toThrow(
      new InvalidStateTransitionError(
        'REFUNDED',
        'register the refund of a MANUAL payment by hand',
      ),
    );
  });
});

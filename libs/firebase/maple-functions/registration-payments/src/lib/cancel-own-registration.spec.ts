import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Unit tests for a customer cancelling their own registration (#130). The
 * emulator round trip is apps/functions-integration-tests-square/src/
 * cancel-own-registration.spec.ts; here are the paths it cannot force: a save
 * that fails after Square refunded, and a mail that fails.
 */

const mocks = vi.hoisted(() => ({
  findByConfirmationNumber: vi.fn(),
  findAllBySquarePaymentId: vi.fn(),
  markCancellationRequested: vi.fn(),
  claimCancellation: vi.fn(),
  releaseCancellation: vi.fn(),
  completeCustomerCancellation: vi.fn(),
  applySquareRefund: vi.fn(),
  findClass: vi.fn(),
  record: vi.fn(),
  queueMail: vi.fn(),
  refundPayment: vi.fn(),
}));

vi.mock('@maple/firebase/functions', () => {
  const endpoint: Record<string, unknown> = {};
  for (const step of ['withAppCheck', 'throttling', 'usingStrings', 'handle']) {
    endpoint[step] = () => endpoint;
  }
  return {
    Functions: { endpoint },
    emailLinkThrottles: () => [],
    queueMail: mocks.queueMail,
    throwInvalidArgument: (m: string) => {
      throw new Error(`invalid-argument: ${m}`);
    },
    throwFailedPrecondition: (m: string) => {
      throw new Error(`failed-precondition: ${m}`);
    },
  };
});
vi.mock('@maple/firebase/database', () => ({
  RegistrationRepository: mocks,
  RegistrationActivityRepository: { record: mocks.record },
  ClassRepository: { findById: mocks.findClass },
}));
vi.mock('@maple/firebase/square', () => ({
  Square: class {
    paymentsService = { refundPayment: mocks.refundPayment };
  },
}));

import type { CancelOwnRegistrationRequest } from '@maple/ts/firebase/api-types';
import { cancelOwnRegistrationAt } from './cancel-own-registration';

// Class on Sat Dec 5 2026 at 10:00 AM Eastern, free until Sat Nov 21, 10:00 AM.
const CLASS = {
  id: 'cls-1',
  name: 'Wheel Pottery',
  sessions: [{ dateTime: new Date('2026-12-05T15:00:00.000Z') }],
  durationMinutes: 120,
};
const BEFORE = new Date('2026-11-21T14:59:59.000Z');
const AFTER = new Date('2026-11-21T15:00:00.000Z');
const ASK = { confirmationNumber: 'ms-abc234', email: 'robin@example.com' };
const STRINGS = {
  ADMIN_ALERT_EMAIL: 'staff@example.com',
  ADMIN_PORTAL_URL: 'https://admin.example.com',
};

const registration = (overrides: Record<string, unknown> = {}) => ({
  id: 'reg-1',
  classId: 'cls-1',
  customerName: 'Robin Ashfield',
  customerEmail: 'robin@example.com',
  confirmationNumber: 'MS-ABC234',
  quantity: 1,
  pricePaidCents: 5300,
  squarePaymentId: 'pay-1',
  status: 'confirmed',
  source: 'web',
  createdAt: new Date('2026-10-01T12:00:00.000Z'),
  ...overrides,
});
const split = {
  squarePaymentId: 'card-pay',
  squareGiftCardPaymentId: 'gc-pay',
  giftCardPaidCents: 2000,
  cardPaidCents: 3300,
};

function given(overrides: Record<string, unknown> = {}) {
  const reg = registration(overrides);
  mocks.findByConfirmationNumber.mockResolvedValue([reg]);
  mocks.findAllBySquarePaymentId.mockResolvedValue([reg]);
  mocks.claimCancellation.mockResolvedValue(reg);
}
const cancel = (now = BEFORE, data: CancelOwnRegistrationRequest = ASK) =>
  cancelOwnRegistrationAt(data, {} as never, STRINGS as never, now);
const mailed = () =>
  mocks.queueMail.mock.calls.map(([m]) => [m.to, m.templateName, m.data]);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  mocks.findClass.mockResolvedValue(CLASS);
  mocks.markCancellationRequested.mockResolvedValue(true);
  mocks.queueMail.mockResolvedValue(true);
  mocks.refundPayment.mockImplementation(async ({ paymentId, amountCents }) => ({
    refundId: `rf-${paymentId}`,
    status: 'PENDING',
    amountCents,
  }));
  given();
});

describe('cancelOwnRegistration', () => {
  it('refunds in full under a stable key, saves, and tells only the customer', async () => {
    expect(await cancel()).toEqual({ outcome: 'cancelled', refundedCents: 5300 });

    expect(mocks.refundPayment).toHaveBeenCalledTimes(1);
    expect(mocks.refundPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentId: 'pay-1',
        amountCents: 5300,
        idempotencyKey: 'refund-reg-1-card',
      })
    );
    expect(mocks.completeCustomerCancellation).toHaveBeenCalledWith(
      'reg-1',
      [{ refundId: 'rf-pay-1', amountCents: 5300, at: BEFORE }],
      BEFORE,
      undefined
    );
    expect(mocks.record).toHaveBeenCalledWith('reg-1', {
      type: 'refunded',
      at: BEFORE,
      byCustomer: true,
      fromStatus: 'confirmed',
      toStatus: 'refunded',
      amountCents: 5300,
      squareRefundIds: ['rf-pay-1'],
    });
    expect(mailed()).toEqual([
      [
        'robin@example.com',
        'registration-cancelled',
        expect.objectContaining({ refundAmount: '$53.00', cardRefund: '$53.00' }),
      ],
    ]);
    expect(mocks.markCancellationRequested).not.toHaveBeenCalled();
    expect(mocks.releaseCancellation).toHaveBeenCalledWith('reg-1');
  });

  it('keeps the reason the customer picked, refunded or handed over', async () => {
    const data = { ...ASK, reason: 'schedule-conflict' as const };
    await cancel(BEFORE, data);
    expect(mocks.completeCustomerCancellation.mock.calls[0][3]).toBe('schedule-conflict');
    given({ source: 'pos' });
    await cancel(BEFORE, data);
    expect(mocks.markCancellationRequested).toHaveBeenCalledWith(
      'reg-1',
      BEFORE,
      'schedule-conflict'
    );
  });

  it('ignores a reason it does not know, and still refunds', async () => {
    const data = { ...ASK, reason: 'nonsense' as never };
    expect(await cancel(BEFORE, data)).toMatchObject({ outcome: 'cancelled' });
    expect(mocks.completeCustomerCancellation.mock.calls[0][3]).toBeUndefined();
  });

  it('splits the refund the way it was paid', async () => {
    given(split);
    expect(await cancel()).toEqual({ outcome: 'cancelled', refundedCents: 5300 });
    expect(
      mocks.refundPayment.mock.calls.map(([r]) => [r.paymentId, r.amountCents, r.idempotencyKey])
    ).toEqual([
      ['card-pay', 3300, 'refund-reg-1-card'],
      ['gc-pay', 2000, 'refund-reg-1-gift-card'],
    ]);
    expect(mailed()[0][2]).toMatchObject({ cardRefund: '$33.00', giftCardRefund: '$20.00' });
  });

  it('just cancels a free one', async () => {
    given({ pricePaidCents: 0, squarePaymentId: undefined });
    expect(await cancel()).toEqual({ outcome: 'cancelled', refundedCents: 0 });
    expect(mocks.refundPayment).not.toHaveBeenCalled();
    expect(mocks.completeCustomerCancellation).toHaveBeenCalledWith('reg-1', [], BEFORE, undefined);
    expect(mocks.record.mock.calls[0][1]).toMatchObject({ type: 'cancelled', byCustomer: true });
    expect(mailed()[0][2]).not.toHaveProperty('refundAmount');
  });

  it('refuses at the deadline, a wrong email and an unknown number the same way', async () => {
    const messages: string[] = [];
    const attempt = (p: Promise<unknown>) =>
      p.catch((e: Error) => void messages.push(e.message));
    await attempt(cancel(AFTER));
    await attempt(cancel(BEFORE, { ...ASK, email: 'other@example.com' }));
    mocks.findByConfirmationNumber.mockResolvedValue([]);
    await attempt(cancel());
    expect(messages).toHaveLength(3);
    expect(new Set(messages).size).toBe(1);
    expect(mocks.claimCancellation).not.toHaveBeenCalled();
    expect(mocks.refundPayment).not.toHaveBeenCalled();
  });

  it.each([
    ['a register sale', { source: 'pos' }],
    ['a private group', { slotStart: new Date('2026-12-05T15:00:00.000Z') }],
    ['an earlier partial refund', { refundedAmountCents: 1000 }],
    ['money paid with no payment id', { squarePaymentId: undefined }],
  ])('hands %s to Katie and moves no money', async (_label, overrides) => {
    given(overrides);
    expect(await cancel()).toMatchObject({ outcome: 'requested' });
    expect(mocks.refundPayment).not.toHaveBeenCalled();
    expect(mocks.completeCustomerCancellation).not.toHaveBeenCalled();
    expect(mocks.markCancellationRequested).toHaveBeenCalledWith('reg-1', BEFORE, undefined);
    expect(mailed().map(([, template]) => template)).toEqual([
      'registration-cancellation-request-staff',
      'registration-cancellation-requested',
    ]);
  });

  it('hands a failed refund to Katie and never says refunded', async () => {
    mocks.refundPayment.mockRejectedValue(new Error('REFUND_DECLINED'));
    expect(await cancel()).toEqual({ outcome: 'requested', refundedCents: 0 });
    expect(mocks.completeCustomerCancellation).not.toHaveBeenCalled();
    expect(mocks.record.mock.calls[0][1]).toMatchObject({
      type: 'refund-failed',
      byCustomer: true,
      error: 'REFUND_DECLINED',
    });
  });

  it('keeps the part that went back when the second refund fails', async () => {
    given(split);
    mocks.refundPayment
      .mockResolvedValueOnce({ refundId: 'rf-card', status: 'PENDING', amountCents: 3300 })
      .mockResolvedValueOnce({ refundId: 'rf-gc', status: 'REJECTED', amountCents: 2000 });
    // Even if saving that part fails, Katie still hears about it.
    mocks.applySquareRefund.mockRejectedValue(new Error('down'));

    expect(await cancel()).toEqual({ outcome: 'requested', refundedCents: 3300 });
    expect(mocks.applySquareRefund).toHaveBeenCalledWith('reg-1', {
      refundId: 'rf-card',
      amountCents: 3300,
      at: BEFORE,
    });
    expect(mailed()[0][2]).toMatchObject({ refundedSoFar: '$33.00' });
  });

  it('finishes on a second try when Square refunded but the save failed', async () => {
    mocks.completeCustomerCancellation.mockRejectedValueOnce(new Error('down'));
    expect(await cancel()).toEqual({ outcome: 'in-progress' });
    expect(mocks.queueMail).not.toHaveBeenCalled();
    expect(mocks.releaseCancellation).toHaveBeenCalledTimes(1);

    expect(await cancel()).toEqual({ outcome: 'cancelled', refundedCents: 5300 });
    const [first, second] = mocks.refundPayment.mock.calls.map(([r]) => r);
    // The very same request, so Square answers with the first refund.
    expect(second).toEqual(first);
  });

  it('moves no money while someone else holds it', async () => {
    mocks.claimCancellation.mockResolvedValue(undefined);
    expect(await cancel()).toEqual({ outcome: 'in-progress' });
    expect(mocks.refundPayment).not.toHaveBeenCalled();
    expect(mocks.releaseCancellation).not.toHaveBeenCalled();
  });

  it('does not say cancelled when staff moved it to another class meanwhile', async () => {
    mocks.claimCancellation.mockResolvedValue(
      registration({ status: 'cancelled', movedToRegistrationId: 'reg-2' })
    );
    expect(await cancel()).toEqual({ outcome: 'in-progress' });
    expect(mocks.refundPayment).not.toHaveBeenCalled();
    expect(mocks.releaseCancellation).toHaveBeenCalled();
  });

  it('goes by the registration as it is once held', async () => {
    mocks.claimCancellation.mockResolvedValue(
      registration({ status: 'refunded', refundedAmountCents: 5300 })
    );
    expect(await cancel()).toEqual({ outcome: 'cancelled', refundedCents: 5300 });
    mocks.claimCancellation.mockResolvedValue(registration({ status: 'no-show' }));
    await expect(cancel()).rejects.toThrow('failed-precondition');
    expect(mocks.refundPayment).not.toHaveBeenCalled();
    expect(mocks.releaseCancellation).toHaveBeenCalledTimes(2);
  });

  it('answers a finished or handed-over one without doing it again', async () => {
    given({ status: 'refunded', refundedAmountCents: 5300 });
    expect(await cancel(AFTER)).toEqual({ outcome: 'cancelled', refundedCents: 5300 });
    given({ cancellationRequestedAt: new Date() });
    expect(await cancel()).toEqual({ outcome: 'requested', refundedCents: 0 });
    expect(mocks.claimCancellation).not.toHaveBeenCalled();
    expect(mocks.queueMail).not.toHaveBeenCalled();
  });

  it('a failed email does not undo a finished cancellation', async () => {
    mocks.queueMail.mockRejectedValue(new Error('mail down'));
    expect(await cancel()).toMatchObject({ outcome: 'cancelled' });
  });

  it('requires both fields', async () => {
    await expect(cancel(BEFORE, { ...ASK, email: ' ' })).rejects.toThrow('invalid-argument');
    await expect(cancel(BEFORE, { ...ASK, confirmationNumber: '' })).rejects.toThrow(
      'invalid-argument'
    );
  });
});

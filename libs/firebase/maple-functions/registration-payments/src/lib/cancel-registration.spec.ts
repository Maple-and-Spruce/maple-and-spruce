import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Unit tests for cancelRegistration. The Square round trip is covered by
 * apps/functions-integration-tests-square/src/cancel-registration.spec.ts;
 * here we pin down what gets written, in particular that a refund records
 * when it happened and how much, which instructor payouts depend on.
 */

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  claim: vi.fn(),
  release: vi.fn(),
  update: vi.fn(),
  refundPayment: vi.fn(),
  markRefundedInSquare: vi.fn(),
  findAllBySquarePaymentId: vi.fn(),
  record: vi.fn(),
}));

vi.mock('@maple/firebase/functions', () => {
  const fail = (message: string) => {
    throw new Error(message);
  };
  return {
    throwFailedPrecondition: fail,
    throwInvalidArgument: fail,
    throwNotFound: (entity: string, id: string) => fail(`${entity} ${id} not found`),
  };
});

vi.mock('@maple/firebase/database', () => ({
  RegistrationRepository: {
    findById: mocks.findById,
    claimCancellation: mocks.claim,
    releaseCancellation: mocks.release,
    update: mocks.update,
    markRefundedInSquare: mocks.markRefundedInSquare,
    findAllBySquarePaymentId: mocks.findAllBySquarePaymentId,
  },
  RegistrationActivityRepository: { record: mocks.record },
}));

vi.mock('@maple/firebase/square', () => ({
  Square: class {
    paymentsService = { refundPayment: mocks.refundPayment };
  },
}));

import { cancelRegistration } from './cancel-registration';

type Handler = (data: unknown, ctx: unknown, secrets: unknown, strings: unknown) => Promise<unknown>;
const handler = cancelRegistration as unknown as Handler;
const call = (data: unknown) => handler(data, { uid: 'uid-1', email: 'staff@example.com' }, {}, {});

const registration = {
  id: 'reg-1',
  status: 'confirmed',
  pricePaidCents: 5300,
  squarePaymentId: 'pay-1',
};

describe('cancelRegistration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findById.mockResolvedValue(registration);
    // Held by nobody else: the registration as findById has it.
    mocks.claim.mockImplementation((id) => mocks.findById(id));
    mocks.update.mockImplementation(async (input) => ({ ...registration, ...input }));
    mocks.refundPayment.mockResolvedValue({ refundId: 'refund-1', status: 'PENDING', amountCents: 5300 });
  });

  it('requires an id', async () => {
    await expect(call({})).rejects.toThrow('Registration ID is required');
  });

  it('rejects an unknown registration', async () => {
    mocks.findById.mockResolvedValue(undefined);
    await expect(call({ id: 'nope' })).rejects.toThrow('not found');
  });

  it('rejects a registration that is already cancelled or refunded', async () => {
    for (const status of ['cancelled', 'refunded']) {
      mocks.findById.mockResolvedValue({ ...registration, status });
      await expect(call({ id: 'reg-1' })).rejects.toThrow(`already ${status}`);
    }
  });

  it('cancels without touching refund fields when no refund is asked for', async () => {
    const result = await call({ id: 'reg-1' });
    expect(mocks.refundPayment).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith({ id: 'reg-1', status: 'cancelled' });
    expect(result).toMatchObject({ refundId: undefined });
  });

  it('records the time, amount and Square id of a refund', async () => {
    const before = Date.now();
    const result = await call({ id: 'reg-1', refund: true });

    expect(mocks.refundPayment).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: 'pay-1', amountCents: 5300 })
    );
    const written = mocks.update.mock.calls[0][0];
    expect(written).toMatchObject({
      id: 'reg-1',
      status: 'refunded',
      refundedAmountCents: 5300,
      squareRefundId: 'refund-1',
      // So the Square webhook's echo of this refund is a no-op (#144).
      squareRefundIds: ['refund-1'],
    });
    expect(written.refundedAt).toBeInstanceOf(Date);
    expect(written.lastRefundAt).toEqual(written.refundedAt);
    expect(written.refundedAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(result).toMatchObject({ refundId: 'refund-1' });
  });

  it('falls back to the charged amount when Square omits the refund amount', async () => {
    mocks.refundPayment.mockResolvedValue({ refundId: 'refund-1', status: 'PENDING', amountCents: 0 });
    await call({ id: 'reg-1', refund: true });
    expect(mocks.update.mock.calls[0][0].refundedAmountCents).toBe(5300);
  });

  it('just cancels a free registration asked to refund', async () => {
    mocks.findById.mockResolvedValue({ ...registration, squarePaymentId: undefined });
    await call({ id: 'reg-1', refund: true });
    expect(mocks.refundPayment).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith({ id: 'reg-1', status: 'cancelled' });
  });

  it('refuses to refund a registration whose status cannot be refunded', async () => {
    mocks.findById.mockResolvedValue({ ...registration, status: 'pending' });
    await expect(call({ id: 'reg-1', refund: true })).rejects.toThrow("status 'pending'");
  });

  describe('one cancellation at a time (#130)', () => {
    it('refuses while someone else is cancelling, and moves no money', async () => {
      mocks.claim.mockResolvedValue(undefined);
      await expect(call({ id: 'reg-1', refund: true })).rejects.toThrow(
        'cancelling this registration right now'
      );
      expect(mocks.refundPayment).not.toHaveBeenCalled();
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.release).not.toHaveBeenCalled();
    });

    it('goes by the registration as it is once held', async () => {
      mocks.claim.mockResolvedValue({ ...registration, status: 'refunded' });
      await expect(call({ id: 'reg-1' })).rejects.toThrow('already refunded');
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.release).toHaveBeenCalledWith('reg-1');
    });

    it('gives the hold back after success and after a failure', async () => {
      await call({ id: 'reg-1', refund: true });
      expect(mocks.release).toHaveBeenCalledTimes(1);
      mocks.refundPayment.mockRejectedValue(new Error('boom'));
      await expect(call({ id: 'reg-1', refund: true })).rejects.toThrow('boom');
      expect(mocks.release).toHaveBeenCalledTimes(2);
    });
  });

  describe('after a customer tried to cancel online (#130)', () => {
    const asked = { ...registration, cancellationRequestedAt: new Date() };
    const keys = () => mocks.refundPayment.mock.calls.map(([r]) => r.idempotencyKey);
    beforeEach(() => mocks.findById.mockResolvedValue(asked));

    it('picks up the refund that try may have made', async () => {
      await call({ id: 'reg-1', refund: true });
      expect(keys()).toEqual(['refund-reg-1-card']);
    });

    it('makes a new refund only when Square plainly refused that one', async () => {
      mocks.refundPayment.mockRejectedValueOnce(
        Object.assign(new Error('REFUND_DECLINED'), { statusCode: 400 })
      );
      await call({ id: 'reg-1', refund: true });
      expect(keys()).toEqual([
        'refund-reg-1-card',
        expect.stringMatching(/^refund-reg-1-\d+$/),
      ]);
      expect(mocks.update.mock.calls[0][0].status).toBe('refunded');
    });

    it('does not try again when Square did not answer', async () => {
      mocks.refundPayment.mockRejectedValue(new Error('timed out'));
      await expect(call({ id: 'reg-1', refund: true })).rejects.toThrow('timed out');
      expect(mocks.refundPayment).toHaveBeenCalledTimes(1);
    });
  });

  it.each(['REJECTED', 'FAILED'])('does not record a refund Square answers %s', async (status) => {
    mocks.refundPayment.mockResolvedValue({ refundId: 'rf-x', status, amountCents: 5300 });
    await expect(call({ id: 'reg-1', refund: true })).rejects.toThrow(status);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  describe('refundedInSquare (#144)', () => {
    it('marks it refunded without calling Square', async () => {
      const flagged = { ...registration, source: 'pos', refundReviewAmountCents: 2000 };
      mocks.findById.mockResolvedValue(flagged);
      mocks.markRefundedInSquare.mockResolvedValue({ ...flagged, status: 'refunded' });

      const result = await call({ id: 'reg-1', refundedInSquare: true });

      expect(mocks.refundPayment).not.toHaveBeenCalled();
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.markRefundedInSquare).toHaveBeenCalledWith(flagged);
      expect(result).toEqual({ registration: { ...flagged, status: 'refunded' } });
    });

    it('rejects asking for a refund and already refunded together', async () => {
      await expect(
        call({ id: 'reg-1', refund: true, refundedInSquare: true })
      ).rejects.toThrow('not both');
      expect(mocks.findById).not.toHaveBeenCalled();
    });

    it('rejects a non-boolean flag', async () => {
      await expect(call({ id: 'reg-1', refundedInSquare: 'yes' })).rejects.toThrow(
        'refundedInSquare must be true or false'
      );
    });

    it('still refuses a registration that is already refunded', async () => {
      mocks.findById.mockResolvedValue({ ...registration, status: 'refunded' });
      await expect(call({ id: 'reg-1', refundedInSquare: true })).rejects.toThrow(
        'already refunded'
      );
      expect(mocks.markRefundedInSquare).not.toHaveBeenCalled();
    });
  });

  describe('history', () => {
    const recorded = () => mocks.record.mock.calls[0];

    it('keeps who cancelled, and that no refund was chosen', async () => {
      await call({ id: 'reg-1' });
      expect(mocks.record).toHaveBeenCalledTimes(1);
      expect(recorded()).toEqual([
        'reg-1',
        {
          type: 'cancelled',
          at: expect.any(Date),
          actorUid: 'uid-1',
          actorEmail: 'staff@example.com',
          fromStatus: 'confirmed',
          toStatus: 'cancelled',
        },
      ]);
    });

    it('keeps a refund', async () => {
      await call({ id: 'reg-1', refund: true });
      expect(recorded()[1]).toMatchObject({
        type: 'refunded',
        toStatus: 'refunded',
        amountCents: 5300,
        squareRefundIds: ['refund-1'],
      });
    });

    it('keeps a refund that failed, and changes nothing else', async () => {
      mocks.refundPayment.mockRejectedValue(new Error('Square said no'));
      await expect(call({ id: 'reg-1', refund: true })).rejects.toThrow('Square said no');
      expect(recorded()[1]).toMatchObject({
        type: 'refund-failed',
        error: 'Square said no',
        actorEmail: 'staff@example.com',
      });
      expect(mocks.update).not.toHaveBeenCalled();
    });

    it('keeps a refund recorded from Square', async () => {
      mocks.markRefundedInSquare.mockResolvedValue({ ...registration, refundedAmountCents: 2000 });
      await call({ id: 'reg-1', refundedInSquare: true });
      expect(recorded()[1]).toMatchObject({
        type: 'recorded-refunded-in-square',
        amountCents: 2000,
      });
    });
  });

  describe('partial refund', () => {
    it('refunds half, cancels, and leaves the rest refundable', async () => {
      mocks.refundPayment.mockResolvedValue({ refundId: 'refund-half', amountCents: 2650 });
      const result = await call({ id: 'reg-1', refund: true, refundCents: 2650 });

      expect(mocks.refundPayment).toHaveBeenCalledWith(
        expect.objectContaining({ paymentId: 'pay-1', amountCents: 2650 })
      );
      const written = mocks.update.mock.calls[0][0];
      expect(written).toMatchObject({
        id: 'reg-1',
        status: 'cancelled',
        refundedAmountCents: 2650,
        squareRefundIds: ['refund-half'],
      });
      expect(written.lastRefundAt).toBeInstanceOf(Date);
      // Not refunded in full: payouts and "Refund the rest" go by these.
      expect(written.refundedAt).toBeUndefined();
      expect(written.squareRefundId).toBeUndefined();
      expect(mocks.record.mock.calls[0][1]).toMatchObject({
        type: 'refunded',
        toStatus: 'cancelled',
        amountCents: 2650,
        squareRefundIds: ['refund-half'],
      });
      expect(result).toMatchObject({ refundId: 'refund-half' });
    });

    it('treats the whole amount as a full refund', async () => {
      await call({ id: 'reg-1', refund: true, refundCents: 5300 });
      expect(mocks.update.mock.calls[0][0]).toMatchObject({
        status: 'refunded',
        squareRefundId: 'refund-1',
      });
    });

    it('refunds the rest of a cancelled registration later', async () => {
      const half = {
        ...registration,
        status: 'cancelled',
        source: 'web',
        refundedAmountCents: 2650,
        squareRefundIds: ['refund-half'],
      };
      mocks.findById.mockResolvedValue(half);
      mocks.findAllBySquarePaymentId.mockResolvedValue([half]);
      mocks.refundPayment.mockResolvedValue({ refundId: 'refund-rest', amountCents: 2650 });

      await call({ id: 'reg-1', refund: true });

      expect(mocks.refundPayment).toHaveBeenCalledWith(
        expect.objectContaining({ amountCents: 2650 })
      );
      expect(mocks.update.mock.calls[0][0]).toMatchObject({
        status: 'refunded',
        refundedAmountCents: 5300,
        squareRefundIds: ['refund-half', 'refund-rest'],
      });
    });

    it('sends a moved original to the registration that has the payment', async () => {
      mocks.findById.mockResolvedValue({
        ...registration,
        status: 'cancelled',
        source: 'pos',
        movedToRegistrationId: 'reg-2',
      });
      for (const request of [{ refund: true }, { refundedInSquare: true }]) {
        await expect(call({ id: 'reg-1', ...request })).rejects.toThrow(
          'moved to another class'
        );
      }
      expect(mocks.refundPayment).not.toHaveBeenCalled();
      expect(mocks.markRefundedInSquare).not.toHaveBeenCalled();
    });

    it('refunds the registration it became, after that is cancelled too', async () => {
      const current = { ...registration, status: 'cancelled', source: 'web' };
      mocks.findById.mockResolvedValue(current);
      mocks.findAllBySquarePaymentId.mockResolvedValue([
        { ...current, id: 'reg-0', movedToRegistrationId: 'reg-1' },
        current,
      ]);
      await call({ id: 'reg-1', refund: true });
      expect(mocks.refundPayment).toHaveBeenCalledTimes(1);
    });

    it.each([
      [0, 'more than $0.00'],
      [-100, 'more than $0.00'],
      [12.5, 'whole number of cents'],
      [5301, 'cannot be more than $53.00'],
    ])('refuses %s cents', async (refundCents, message) => {
      await expect(
        call({ id: 'reg-1', refund: true, refundCents })
      ).rejects.toThrow(message);
      expect(mocks.refundPayment).not.toHaveBeenCalled();
      expect(mocks.update).not.toHaveBeenCalled();
    });

    it('refuses an amount without a refund, or that is not a number', async () => {
      await expect(call({ id: 'reg-1', refundCents: 100 })).rejects.toThrow(
        'needs a refund'
      );
      await expect(
        call({ id: 'reg-1', refund: true, refundCents: '100' })
      ).rejects.toThrow('must be a number');
    });

    it('refunds the card before the gift card', async () => {
      mocks.findById.mockResolvedValue({
        ...registration,
        squarePaymentId: 'card-pay',
        squareGiftCardPaymentId: 'gc-pay',
        giftCardPaidCents: 2000,
        cardPaidCents: 3300,
      });
      mocks.refundPayment
        .mockResolvedValueOnce({ refundId: 'rf-card', amountCents: 3300 })
        .mockResolvedValueOnce({ refundId: 'rf-gc', amountCents: 700 });

      await call({ id: 'reg-1', refund: true, refundCents: 4000 });

      expect(mocks.refundPayment).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ paymentId: 'card-pay', amountCents: 3300 })
      );
      expect(mocks.refundPayment).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ paymentId: 'gc-pay', amountCents: 700 })
      );
      // Square refuses a key over 45 characters; a real document id is 20.
      for (const [refund] of mocks.refundPayment.mock.calls) {
        expect(refund.idempotencyKey.length - 'reg-1'.length + 20).toBeLessThanOrEqual(45);
      }
      expect(mocks.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'cancelled',
          refundedAmountCents: 4000,
          squareRefundIds: ['rf-card', 'rf-gc'],
        })
      );
      expect(mocks.record.mock.calls.at(-1)?.[1]).toMatchObject({
        type: 'refunded',
        toStatus: 'cancelled',
        amountCents: 4000,
      });
    });
  });

  describe('already cancelled', () => {
    const cancelled = { ...registration, status: 'cancelled', source: 'web' };
    beforeEach(() => {
      mocks.findById.mockResolvedValue(cancelled);
      mocks.findAllBySquarePaymentId.mockResolvedValue([cancelled]);
    });

    it('refunds it', async () => {
      const result = await call({ id: 'reg-1', refund: true });
      expect(result).toMatchObject({ refundId: 'refund-1' });
      expect(mocks.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'refunded', refundedAmountCents: 5300 })
      );
      expect(mocks.record.mock.calls[0][1]).toMatchObject({
        type: 'refunded',
        fromStatus: 'cancelled',
      });
    });

    it('refunds only what has not gone back yet', async () => {
      mocks.findById.mockResolvedValue({ ...cancelled, refundedAmountCents: 2000 });
      mocks.refundPayment.mockResolvedValue({ refundId: 'refund-2', amountCents: 3300 });
      await call({ id: 'reg-1', refund: true });
      expect(mocks.refundPayment).toHaveBeenCalledWith(
        expect.objectContaining({ amountCents: 3300 })
      );
      expect(mocks.update.mock.calls[0][0].refundedAmountCents).toBe(5300);
      expect(mocks.record.mock.calls[0][1].amountCents).toBe(3300);
    });

    it.each([{ refund: true }, { refundedInSquare: true }])(
      'refuses %j when a moved registration shares the payment',
      async (choice) => {
        mocks.findAllBySquarePaymentId.mockResolvedValue([
          cancelled,
          { ...cancelled, id: 'reg-2', status: 'confirmed' },
        ]);
        await expect(call({ id: 'reg-1', ...choice })).rejects.toThrow('shares this payment');
        expect(mocks.refundPayment).not.toHaveBeenCalled();
        expect(mocks.markRefundedInSquare).not.toHaveBeenCalled();
      }
    );

    it('records a Square refund on a POS sale that shares its payment', async () => {
      mocks.findById.mockResolvedValue({ ...cancelled, source: 'pos' });
      mocks.markRefundedInSquare.mockResolvedValue({ ...cancelled, status: 'refunded' });
      await call({ id: 'reg-1', refundedInSquare: true });
      expect(mocks.markRefundedInSquare).toHaveBeenCalled();
    });

    it('refuses one nothing was paid on, or whose money already went back', async () => {
      mocks.findById.mockResolvedValue({ ...cancelled, squarePaymentId: undefined });
      await expect(call({ id: 'reg-1', refund: true })).rejects.toThrow('Nothing was paid');
      mocks.findById.mockResolvedValue({ ...cancelled, refundedAmountCents: 5300 });
      await expect(call({ id: 'reg-1', refund: true })).rejects.toThrow('already been refunded');
      expect(mocks.refundPayment).not.toHaveBeenCalled();
    });
  });

  describe('paid with a gift card (#301)', () => {
    const split = {
      ...registration,
      pricePaidCents: 5300,
      squarePaymentId: 'card-pay',
      squareGiftCardPaymentId: 'gc-pay',
      giftCardPaidCents: 2000,
      cardPaidCents: 3300,
      classCertificateCoverCents: 500,
    };

    it('refunds the card and the gift card each their own share', async () => {
      mocks.findById.mockResolvedValue(split);
      mocks.refundPayment
        .mockResolvedValueOnce({ refundId: 'rf-card', status: 'PENDING', amountCents: 3300 })
        .mockResolvedValueOnce({ refundId: 'rf-gc', status: 'PENDING', amountCents: 2000 });

      const result = await call({ id: 'reg-1', refund: true });

      expect(mocks.refundPayment).toHaveBeenNthCalledWith(1, {
        paymentId: 'card-pay',
        amountCents: 3300,
        idempotencyKey: 'refund-reg-1-card',
        reason: 'Class registration cancelled',
      });
      expect(mocks.refundPayment).toHaveBeenNthCalledWith(2, {
        paymentId: 'gc-pay',
        amountCents: 2000,
        idempotencyKey: 'refund-reg-1-gift-card',
        reason: 'Class registration cancelled',
      });
      // 5300 in all: the 500 certificate cover is never refunded as cash.
      expect(mocks.update).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'reg-1',
          status: 'refunded',
          refundedAmountCents: 5300,
          squareRefundId: 'rf-card',
          squareRefundIds: ['rf-card', 'rf-gc'],
        })
      );
      expect(result).toMatchObject({ refundId: 'rf-card' });
    });

    it('refunds a registration the gift card paid for alone back onto the card', async () => {
      mocks.findById.mockResolvedValue({
        ...registration,
        squarePaymentId: 'gc-pay',
        squareGiftCardPaymentId: 'gc-pay',
        giftCardPaidCents: 5300,
        cardPaidCents: 0,
      });
      mocks.refundPayment.mockResolvedValue({ refundId: 'rf-gc', status: 'PENDING', amountCents: 5300 });

      await call({ id: 'reg-1', refund: true });

      expect(mocks.refundPayment).toHaveBeenCalledTimes(1);
      expect(mocks.refundPayment).toHaveBeenCalledWith(
        expect.objectContaining({ paymentId: 'gc-pay', amountCents: 5300 })
      );
    });

    it('records what went back and tells the admin when the second refund fails', async () => {
      mocks.findById.mockResolvedValue(split);
      mocks.refundPayment
        .mockResolvedValueOnce({ refundId: 'rf-card', status: 'PENDING', amountCents: 3300 })
        .mockRejectedValueOnce(new Error('Square refund error: boom'));

      await expect(call({ id: 'reg-1', refund: true })).rejects.toThrow(
        /\$33\.00 has been refunded so far\. The \$20\.00 refund to the gift card failed/
      );
      expect(mocks.update).toHaveBeenCalledTimes(1);
      const written = mocks.update.mock.calls[0][0];
      expect(written).toMatchObject({
        id: 'reg-1',
        refundedAmountCents: 3300,
        squareRefundIds: ['rf-card'],
      });
      expect(written.status).toBeUndefined();
      expect(mocks.record.mock.calls[0][1]).toMatchObject({
        type: 'refund-failed',
        amountCents: 3300,
        squareRefundIds: ['rf-card'],
      });
    });

    it('does not count a refund twice when retried after a partial failure', async () => {
      mocks.findById.mockResolvedValue({
        ...split,
        refundedAmountCents: 3300,
        squareRefundIds: ['rf-card'],
      });
      mocks.refundPayment
        .mockResolvedValueOnce({ refundId: 'rf-card', status: 'COMPLETED', amountCents: 3300 })
        .mockResolvedValueOnce({ refundId: 'rf-gc', status: 'PENDING', amountCents: 2000 });

      await call({ id: 'reg-1', refund: true });

      expect(mocks.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'refunded',
          refundedAmountCents: 5300,
          squareRefundIds: ['rf-card', 'rf-gc'],
        })
      );
    });

    it('cancels without refunding when no refund is asked for', async () => {
      mocks.findById.mockResolvedValue(split);
      await call({ id: 'reg-1' });
      expect(mocks.refundPayment).not.toHaveBeenCalled();
      expect(mocks.update).toHaveBeenCalledWith({ id: 'reg-1', status: 'cancelled' });
    });

    it('refuses a status that cannot be refunded', async () => {
      mocks.findById.mockResolvedValue({ ...split, status: 'pending' });
      await expect(call({ id: 'reg-1', refund: true })).rejects.toThrow("status 'pending'");
    });
  });
});

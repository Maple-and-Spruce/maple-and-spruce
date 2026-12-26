import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  regFindById: vi.fn(),
  regUpdate: vi.fn(),
  sectionFindById: vi.fn(),
  chargesByReg: vi.fn(),
  chargeUpdate: vi.fn(),
  refundPayment: vi.fn(),
}));

vi.mock('@maple/firebase/functions', () => {
  class HttpsError extends Error {
    constructor(public code: string, message: string) {
      super(message);
    }
  }
  return {
    throwInvalidArgument: (m: string) => {
      throw new HttpsError('invalid-argument', m);
    },
    throwNotFound: (e: string, id: string) => {
      throw new HttpsError('not-found', `${e} not found: ${id}`);
    },
    throwFailedPrecondition: (m: string) => {
      throw new HttpsError('failed-precondition', m);
    },
  };
});

vi.mock('@maple/firebase/square', () => ({
  MT_SQUARE_KEYS: {},
  Square: class {
    paymentsService = { refundPayment: mocks.refundPayment };
  },
}));

vi.mock('@maple/firebase/database', () => ({
  MusicTogetherRegistrationRepository: {
    findById: mocks.regFindById,
    update: mocks.regUpdate,
  },
  MusicTogetherSectionRepository: { findById: mocks.sectionFindById },
  MusicTogetherScheduledChargeRepository: {
    findByRegistrationId: mocks.chargesByReg,
    update: mocks.chargeUpdate,
  },
}));

import { MAX_SQUARE_IDEMPOTENCY_KEY_LENGTH } from '@maple/ts/domain';
import { cancelMusicTogetherRegistration } from './cancel-music-together-registration';

const handler = cancelMusicTogetherRegistration as unknown as (...args: unknown[]) => Promise<unknown>;

const SECRETS = { MT_SQUARE_ACCESS_TOKEN: 'tok' };
const STRINGS = { MT_SQUARE_ENV: 'LOCAL', MT_SQUARE_LOCATION_ID: 'MT_LOC', MT_SALES_TAX_RATE: '0.0' };
function run(data: unknown) {
  return handler(data, {}, SECRETS, STRINGS);
}

// First class far in the future → pre-class (refundable).
const futureSection = {
  id: 'sec-1',
  sessions: [{ dateTime: new Date(Date.now() + 30 * 86_400_000) }],
};
// First class in the past → non-refundable.
const startedSection = {
  id: 'sec-1',
  sessions: [{ dateTime: new Date(Date.now() - 30 * 86_400_000) }],
};

const installmentReg = {
  id: 'reg-1',
  sectionId: 'sec-1',
  status: 'confirmed',
  pricePaidCents: 13200,
  squarePaymentId: 'pay-1',
};

describe('cancelMusicTogetherRegistration', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.regFindById.mockResolvedValue(installmentReg);
    mocks.regUpdate.mockImplementation(async (i) => i);
    mocks.refundPayment.mockResolvedValue({ refundId: 'ref-1' });
    mocks.chargesByReg.mockResolvedValue([
      { id: 'chg-2', status: 'scheduled' },
    ]);
  });

  it('before first class: refunds paid amount minus $25, cancels scheduled charges, marks refunded', async () => {
    mocks.sectionFindById.mockResolvedValue(futureSection);

    const result = (await run({ registrationId: 'reg-1' })) as {
      status: string;
      refundCents: number;
      refundId?: string;
      cancelledChargeCount: number;
    };

    expect(mocks.refundPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentId: 'pay-1',
        amountCents: 13200 - 2500,
        idempotencyKey: 'mtrefund-reg-1', // stable
      })
    );
    expect(mocks.chargeUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'chg-2', status: 'cancelled' })
    );
    expect(result.status).toBe('refunded');
    expect(result.refundCents).toBe(10700);
    expect(result.cancelledChargeCount).toBe(1);
    expect(mocks.regUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'reg-1', status: 'refunded' })
    );
  });

  it('after first class: no refund, still cancels scheduled charges, marks cancelled', async () => {
    mocks.sectionFindById.mockResolvedValue(startedSection);

    const result = (await run({ registrationId: 'reg-1' })) as {
      status: string;
      refundCents: number;
      cancelledChargeCount: number;
    };

    expect(mocks.refundPayment).not.toHaveBeenCalled();
    expect(mocks.chargeUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'chg-2', status: 'cancelled' })
    );
    expect(result.status).toBe('cancelled');
    expect(result.refundCents).toBe(0);
    expect(result.cancelledChargeCount).toBe(1);
  });

  it('leaves already-paid charges alone', async () => {
    mocks.sectionFindById.mockResolvedValue(futureSection);
    mocks.chargesByReg.mockResolvedValue([
      { id: 'chg-paid', status: 'paid' },
      { id: 'chg-sched', status: 'scheduled' },
    ]);

    const result = (await run({ registrationId: 'reg-1' })) as {
      cancelledChargeCount: number;
    };

    expect(result.cancelledChargeCount).toBe(1);
    expect(mocks.chargeUpdate).toHaveBeenCalledTimes(1);
    expect(mocks.chargeUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'chg-sched' })
    );
  });

  it('404s an unknown registration', async () => {
    mocks.regFindById.mockResolvedValue(undefined);
    await expect(run({ registrationId: 'nope' })).rejects.toThrow(/not found/i);
  });

  it('rejects an already-cancelled registration', async () => {
    mocks.regFindById.mockResolvedValue({ ...installmentReg, status: 'cancelled' });
    await expect(run({ registrationId: 'reg-1' })).rejects.toThrow(/already/i);
    expect(mocks.refundPayment).not.toHaveBeenCalled();
  });

  it('requires a registration id', async () => {
    await expect(run({})).rejects.toThrow(/required/i);
  });

  it('admin partial refund: refunds the chosen amount against the reg payment', async () => {
    mocks.sectionFindById.mockResolvedValue(futureSection);

    const result = (await run({
      registrationId: 'reg-1',
      refundCents: 5000,
    })) as { status: string; refundCents: number; cancelledChargeCount: number };

    expect(mocks.refundPayment).toHaveBeenCalledTimes(1);
    expect(mocks.refundPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentId: 'pay-1',
        amountCents: 5000,
        idempotencyKey: 'mtrefund-reg-1', // stable
      })
    );
    // Section policy is NOT consulted when an explicit amount is given.
    expect(mocks.sectionFindById).not.toHaveBeenCalled();
    expect(result.status).toBe('refunded');
    expect(result.refundCents).toBe(5000);
    expect(result.cancelledChargeCount).toBe(1);
  });

  it('admin full refund overrides the $25 policy fee', async () => {
    mocks.sectionFindById.mockResolvedValue(futureSection);

    const result = (await run({
      registrationId: 'reg-1',
      refundCents: 13200,
    })) as { refundCents: number };

    expect(mocks.refundPayment).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: 'pay-1', amountCents: 13200 })
    );
    expect(result.refundCents).toBe(13200);
  });

  it('admin refund of 0 cancels without a Square refund', async () => {
    const result = (await run({
      registrationId: 'reg-1',
      refundCents: 0,
    })) as { status: string; refundCents: number };

    expect(mocks.refundPayment).not.toHaveBeenCalled();
    expect(result.status).toBe('cancelled');
    expect(result.refundCents).toBe(0);
  });

  it('rejects an over-refund above the captured amount (before any Square call)', async () => {
    await expect(
      run({ registrationId: 'reg-1', refundCents: 13201 })
    ).rejects.toThrow(/exceeds/i);
    expect(mocks.refundPayment).not.toHaveBeenCalled();
    expect(mocks.regUpdate).not.toHaveBeenCalled();
  });

  it('rejects a negative / non-integer refund amount', async () => {
    await expect(
      run({ registrationId: 'reg-1', refundCents: -1 })
    ).rejects.toThrow(/whole number|non-negative/i);
    await expect(
      run({ registrationId: 'reg-1', refundCents: 12.5 })
    ).rejects.toThrow(/whole number|non-negative/i);
    expect(mocks.refundPayment).not.toHaveBeenCalled();
  });

  it('installment-aware: a partial refund spans a paid installment payment', async () => {
    // Reg payment 13200 (installment 1) + a paid installment 2 of 12000.
    mocks.chargesByReg.mockResolvedValue([
      {
        id: 'chg-2',
        status: 'paid',
        squarePaymentId: 'pay-2',
        amountCents: 12000,
        installmentNumber: 2,
      },
    ]);
    mocks.refundPayment.mockImplementation(async (input: { paymentId: string }) => ({
      refundId: `ref-${input.paymentId}`,
    }));

    const result = (await run({
      registrationId: 'reg-1',
      refundCents: 20000, // 13200 from reg payment + 6800 from installment 2
    })) as { refundCents: number; refundId?: string; refundIds?: string[] };

    expect(mocks.refundPayment).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        paymentId: 'pay-1',
        amountCents: 13200,
        idempotencyKey: 'mtrefund-reg-1',
      })
    );
    expect(mocks.refundPayment).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        paymentId: 'pay-2',
        amountCents: 6800,
        idempotencyKey: expect.stringMatching(/^mtrefund-i-[0-9a-f]{16}$/),
      })
    );
    expect(result.refundCents).toBe(20000);
    expect(result.refundId).toBe('ref-pay-1');
    expect(result.refundIds).toEqual(['ref-pay-1', 'ref-pay-2']);
  });

  it('installment-aware: over-refund rejected against total captured (reg + paid installment)', async () => {
    mocks.chargesByReg.mockResolvedValue([
      {
        id: 'chg-2',
        status: 'paid',
        squarePaymentId: 'pay-2',
        amountCents: 12000,
        installmentNumber: 2,
      },
    ]);
    // Total captured = 25200; 25201 must be rejected.
    await expect(
      run({ registrationId: 'reg-1', refundCents: 25201 })
    ).rejects.toThrow(/exceeds/i);
    expect(mocks.refundPayment).not.toHaveBeenCalled();
  });

  it('policy default clamps to captured when the reg has no payment on file', async () => {
    mocks.sectionFindById.mockResolvedValue(futureSection);
    mocks.regFindById.mockResolvedValue({
      ...installmentReg,
      squarePaymentId: undefined,
    });

    const result = (await run({ registrationId: 'reg-1' })) as {
      status: string;
      refundCents: number;
    };

    expect(mocks.refundPayment).not.toHaveBeenCalled();
    expect(result.status).toBe('cancelled');
    expect(result.refundCents).toBe(0);
  });

  describe('when a refund spans two payments', () => {
    // Real lengths: a 20-character document id and Square payment ids. Short
    // ids are what hid the over-long key.
    const REG = 'AbCdEfGhIjKlMnOpQrSt';
    const FIRST = 'bP9mAsEYZUGjjGThc5ndfJKzvLQY';
    const SECOND = 'xR4kTnWQ2VHccLMzr7pdgXNbsYZY';
    let stored: Record<string, unknown>;

    const refused = () =>
      Object.assign(new Error('Status code: 400\nBody: {}'), {
        statusCode: 400,
        errors: [{ code: 'REFUND_DECLINED', detail: 'The refund was declined.' }],
      });
    const cancel = (refundCents?: number) => run({ registrationId: REG, refundCents });
    const refundsAsked = () => mocks.refundPayment.mock.calls.map(([input]) => input);

    beforeEach(() => {
      stored = { ...installmentReg, id: REG, squarePaymentId: FIRST };
      mocks.regFindById.mockImplementation(async () => ({ ...stored }));
      mocks.regUpdate.mockImplementation(async (update) => Object.assign(stored, update));
      mocks.chargesByReg.mockResolvedValue([
        { id: 'chg-2', status: 'paid', squarePaymentId: SECOND, amountCents: 13200, installmentNumber: 2 },
        { id: 'chg-3', status: 'scheduled', installmentNumber: 3 },
      ]);
      mocks.refundPayment.mockImplementation(async (input: { paymentId: string }) => ({
        refundId: `ref-${input.paymentId}`,
        status: 'PENDING',
      }));
    });

    it('sends keys Square accepts, different per payment, the first one unchanged', async () => {
      await cancel(26400);
      const keys = refundsAsked().map((r) => r.idempotencyKey);
      expect(keys[0]).toBe(`mtrefund-${REG}`);
      expect(new Set(keys).size).toBe(2);
      for (const key of keys) {
        expect(key.length).toBeLessThanOrEqual(MAX_SQUARE_IDEMPOTENCY_KEY_LENGTH);
      }
    });

    it('records what went back and stops future charges when the second is refused', async () => {
      mocks.refundPayment
        .mockResolvedValueOnce({ refundId: 'ref-1', status: 'PENDING' })
        .mockRejectedValueOnce(refused());

      await expect(cancel(20000)).rejects.toThrow(
        '$132.00 has been refunded so far. The $68.00 refund failed (The refund was declined).'
      );
      expect(stored).toMatchObject({
        status: 'confirmed',
        refund: {
          requestedCents: 20000,
          accepted: [{ squarePaymentId: FIRST, squareRefundId: 'ref-1', amountCents: 13200 }],
          error: 'The refund was declined',
        },
      });
      expect(mocks.chargeUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'chg-3', status: 'cancelled' })
      );
    });

    it.each([20000, undefined])('a retry (%s) sends only what is left, under the same key', async (amount) => {
      mocks.refundPayment
        .mockResolvedValueOnce({ refundId: 'ref-1', status: 'PENDING' })
        .mockRejectedValueOnce(refused());
      await expect(cancel(20000)).rejects.toThrow();

      const result = await cancel(amount);

      const asked = refundsAsked();
      expect(asked.map((r) => r.paymentId)).toEqual([FIRST, SECOND, SECOND]);
      expect(asked[2]).toEqual(asked[1]);
      expect(result).toMatchObject({
        status: 'refunded',
        refundCents: 20000,
        refundIds: ['ref-1', `ref-${SECOND}`],
      });
      expect(stored['status']).toBe('refunded');
      expect(stored['refund']).not.toHaveProperty('error');
    });

    it('after a partial refund, refuses less than went back and accepts exactly that', async () => {
      mocks.refundPayment
        .mockResolvedValueOnce({ refundId: 'ref-1', status: 'PENDING' })
        .mockRejectedValueOnce(refused());
      await expect(cancel(20000)).rejects.toThrow();

      await expect(cancel(0)).rejects.toThrow('$132.00 has already been refunded');
      await expect(cancel(13200)).resolves.toMatchObject({ status: 'refunded', refundCents: 13200 });
      expect(mocks.refundPayment).toHaveBeenCalledTimes(2);
    });

    it('changes nothing when the first refund is plainly refused', async () => {
      mocks.refundPayment.mockRejectedValueOnce(refused());
      await expect(cancel(20000)).rejects.toThrow('The $132.00 refund failed');
      expect(mocks.regUpdate).not.toHaveBeenCalled();
      expect(mocks.chargeUpdate).not.toHaveBeenCalled();
    });

    it.each([
      ['a timeout', new Error('Request timed out')],
      ['a reused key', Object.assign(new Error('x'), { statusCode: 400, errors: [{ code: 'IDEMPOTENCY_KEY_REUSED' }] })],
    ])('treats %s as money that may have moved', async (_name, error) => {
      mocks.refundPayment.mockRejectedValueOnce(error);
      await expect(cancel(20000)).rejects.toThrow('may or may not have gone through');
      expect(stored).toMatchObject({ status: 'confirmed', refund: { requestedCents: 20000, accepted: [] } });
      expect(mocks.chargeUpdate).toHaveBeenCalledTimes(1);
    });

    it('does not count a refund Square answers as FAILED', async () => {
      mocks.refundPayment.mockResolvedValueOnce({ refundId: 'ref-1', status: 'FAILED' });
      await expect(cancel(5000)).rejects.toThrow('Square answered FAILED');
      expect(mocks.regUpdate).not.toHaveBeenCalled();
    });
  });
});

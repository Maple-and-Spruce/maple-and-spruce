import { describe, expect, it } from 'vitest';
import {
  describeRegistrationActivity,
  refundableAmountCents,
  type RegistrationActivity,
} from './registration-activity';

const base = { id: 'a', at: new Date('2026-12-01T15:00:00Z') };

describe('describeRegistrationActivity', () => {
  it.each<[Partial<RegistrationActivity>, string]>([
    [{ type: 'cancelled' }, 'Cancelled without a refund'],
    [
      { type: 'refunded', fromStatus: 'confirmed', amountCents: 6360 },
      'Cancelled and refunded $63.60',
    ],
    [
      { type: 'refunded', fromStatus: 'cancelled', amountCents: 6360 },
      'Refunded $63.60 after cancelling',
    ],
    [
      { type: 'recorded-refunded-in-square', amountCents: 2000 },
      'Recorded as already refunded in Square: $20.00',
    ],
    [{ type: 'refund-failed' }, 'Refund failed'],
    [
      { type: 'refund-failed', amountCents: 3300 },
      'Refund failed after $33.00 went back',
    ],
    [
      { type: 'refunded-in-square', amountCents: 500 },
      'Square reported a refund of $5.00',
    ],
    [
      { type: 'status-changed', fromStatus: 'confirmed', toStatus: 'no-show' },
      'Status changed from confirmed to no-show',
    ],
    [{ type: 'status-changed' }, 'Status changed from unknown to unknown'],
  ])('%j', (activity, text) => {
    expect(
      describeRegistrationActivity({ ...base, ...activity } as RegistrationActivity)
    ).toBe(text);
  });
});

describe('refundableAmountCents', () => {
  it('is what has not gone back yet, never below zero', () => {
    expect(refundableAmountCents({ pricePaidCents: 6360 })).toBe(6360);
    expect(
      refundableAmountCents({ pricePaidCents: 6360, refundedAmountCents: 2000 })
    ).toBe(4360);
    expect(
      refundableAmountCents({ pricePaidCents: 100, refundedAmountCents: 200 })
    ).toBe(0);
  });
});

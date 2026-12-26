import { describe, expect, it } from 'vitest';
import {
  describeRegistrationActivity,
  refundableAmountCents,
  halfRefundCents,
  parseDollarsToCents,
  refundAmountError,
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
      { type: 'refunded', fromStatus: 'confirmed', toStatus: 'cancelled', amountCents: 3180 },
      'Cancelled and partly refunded $31.80',
    ],
    [
      { type: 'refunded', fromStatus: 'cancelled', toStatus: 'cancelled', amountCents: 3180 },
      'Partly refunded $31.80 after cancelling',
    ],
    [
      { type: 'recorded-refunded-in-square', amountCents: 2000 },
      'Recorded as already refunded in Square: $20.00',
    ],
    [{ type: 'refund-failed' }, 'Refund failed'],
    [
      { type: 'cancelled', byCustomer: true },
      'Cancelled online by the customer, nothing to refund',
    ],
    [
      { type: 'refunded', byCustomer: true, amountCents: 6360 },
      'Cancelled online by the customer and refunded $63.60',
    ],
    [
      { type: 'refund-failed', byCustomer: true },
      'Customer cancelled online, but the refund failed',
    ],
    [
      { type: 'refund-failed', byCustomer: true, amountCents: 3300 },
      'Customer cancelled online, but the refund failed after $33.00 went back',
    ],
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

describe('halfRefundCents', () => {
  it('halves what is left, to the nearest cent', () => {
    expect(halfRefundCents({ pricePaidCents: 7950 })).toBe(3975);
    expect(halfRefundCents({ pricePaidCents: 5301 })).toBe(2651);
    expect(
      halfRefundCents({ pricePaidCents: 8000, refundedAmountCents: 2000 })
    ).toBe(3000);
  });
});

describe('refundAmountError', () => {
  it('accepts a whole amount up to what is left', () => {
    expect(refundAmountError(1, 5300)).toBeUndefined();
    expect(refundAmountError(5300, 5300)).toBeUndefined();
  });

  it('says what is wrong otherwise', () => {
    expect(refundAmountError(0, 5300)).toMatch('more than $0.00');
    expect(refundAmountError(10.5, 5300)).toMatch('whole number');
    expect(refundAmountError(NaN, 5300)).toMatch('whole number');
    expect(refundAmountError(5301, 5300)).toBe(
      'Refund amount cannot be more than $53.00'
    );
  });
});

describe('parseDollarsToCents', () => {
  it.each([
    ['39.75', 3975],
    ['$40', 4000],
    [' 1,200.5 ', 120050],
    ['0.1', 10],
  ])('%s is %i cents', (text, cents) => {
    expect(parseDollarsToCents(text)).toBe(cents);
  });

  it.each(['', 'abc', '1.234', '-5', '$'])('%j is not an amount', (text) => {
    expect(parseDollarsToCents(text)).toBeNaN();
  });
});

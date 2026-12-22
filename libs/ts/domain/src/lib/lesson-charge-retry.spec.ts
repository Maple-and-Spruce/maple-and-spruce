import { describe, expect, it } from 'vitest';
import {
  chargeMayHaveGoneThrough,
  chargeToSettle,
  lessonChargeIdempotencyKey,
  retryIdempotencyKey,
  type LessonScheduledCharge,
} from './lesson-scheduled-charge';

const charge = (over: Partial<LessonScheduledCharge> = {}): LessonScheduledCharge => ({
  id: 'chg-1',
  studentId: 's',
  ruleId: 'manual',
  lessonIds: ['a'],
  amountCents: 3500,
  dueAt: new Date(),
  status: 'failed',
  idempotencyKey: lessonChargeIdempotencyKey('chg-1'),
  createdAt: new Date(),
  updatedAt: new Date('2026-06-02T12:00:00Z'),
  ...over,
});

describe('retryIdempotencyKey', () => {
  it('a declined charge gets a new key each time, within the length Square allows', () => {
    const first = retryIdempotencyKey(charge({ failure: 'declined' }));
    const second = retryIdempotencyKey(charge({ ...first, failure: 'declined' }));
    const keys = [charge().idempotencyKey, first.idempotencyKey, second.idempotencyKey];
    expect(new Set(keys).size).toBe(3);
    expect(keys.every((key) => key.length <= 45)).toBe(true);
    expect([first.retries, second.retries]).toEqual([1, 2]);
  });

  it.each(['unknown', 'rejected', undefined] as const)(
    'after a failure that is %s it repeats the same key, since money may have moved',
    (failure) => {
      expect(retryIdempotencyKey(charge({ failure }))).toEqual({
        idempotencyKey: charge().idempotencyKey,
        retries: 0,
      });
    }
  );

  it('a retry that goes quiet is itself repeated, not started over', () => {
    const retry = retryIdempotencyKey(charge({ failure: 'declined' }));
    expect(retryIdempotencyKey(charge({ ...retry, failure: 'unknown' }))).toEqual(retry);
  });
});

it.each([
  [{ status: 'failed', failure: 'declined' }, false],
  [{ status: 'failed', failure: 'rejected' }, false],
  [{ status: 'failed', failure: 'unknown' }, true],
  [{ status: 'failed' }, true],
  [{ status: 'charging' }, true],
] as const)('%o may have gone through: %s', (state, expected) => {
  expect(chargeMayHaveGoneThrough(state)).toBe(expected);
});

describe('chargeToSettle', () => {
  const now = new Date('2026-06-02T12:05:00Z');
  it('puts a failed charge first, then one still being taken', () => {
    const busy = charge({ id: 'busy', status: 'charging' });
    expect(chargeToSettle([charge({ status: 'paid' }), busy], now)?.id).toBe('busy');
    expect(chargeToSettle([busy, charge()], now)?.id).toBe('chg-1');
  });
  it('does not wait for ever on one that got stuck, or on anything settled', () => {
    const later = new Date('2026-06-02T12:20:00Z');
    expect(chargeToSettle([charge({ status: 'charging' })], later)).toBeUndefined();
    expect(
      chargeToSettle((['paid', 'waived', 'cancelled', 'scheduled'] as const).map((status) => charge({ status })), now)
    ).toBeUndefined();
  });
});

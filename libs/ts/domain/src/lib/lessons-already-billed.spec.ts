import { describe, it, expect } from 'vitest';
import { lessonsAlreadyBilled } from './lesson-billing-state';
import type { InvoiceStatus } from './invoice';
import type { LessonChargeStatus } from './lesson-scheduled-charge';

const at = new Date('2026-06-02T00:00:00.000Z');
const charge = (status: LessonChargeStatus, ...lessonIds: string[]) => ({
  status, lessonIds, dueAt: at, updatedAt: at,
});
const invoice = (status: InvoiceStatus, ...lessonIds: string[]) => ({
  status,
  lineItems: lessonIds.map((lessonId) => ({
    id: lessonId, description: 'Lesson', lessonId, quantity: 1, unitAmountCents: 1, subtotalCents: 1,
  })),
});

describe('lessonsAlreadyBilled', () => {
  it.each([
    ['draft', true], ['sent', true], ['paid', true], ['void', false],
  ] as const)('a lesson on a %s invoice: billed %s', (status, billed) => {
    expect(lessonsAlreadyBilled(['a'], [], [invoice(status, 'a')])).toEqual(billed ? ['a'] : []);
  });

  // A declined card's charge is still retryable, so it must be waived or
  // cancelled first; after that an invoice is the way to collect.
  it.each([
    ['scheduled', true], ['charging', true], ['paid', true], ['failed', true],
    ['waived', false], ['cancelled', false],
  ] as const)('a lesson on a %s charge: billed %s', (status, billed) => {
    expect(lessonsAlreadyBilled(['a'], [charge(status, 'a')], [])).toEqual(billed ? ['a'] : []);
  });

  it('a paid charge wins over an earlier cancelled one', () => {
    expect(lessonsAlreadyBilled(['a'], [charge('cancelled', 'a'), charge('paid', 'a')], [])).toEqual(['a']);
  });

  it('names each clashing lesson once, and only those', () => {
    expect(
      lessonsAlreadyBilled(['a', 'a', 'b', 'c'], [charge('paid', 'b')], [invoice('sent', 'a')])
    ).toEqual(['a', 'b']);
  });
});

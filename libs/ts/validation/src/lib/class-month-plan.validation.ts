/**
 * What was decided about one month's classes. The month becomes a Firestore
 * document id, so it must be exactly `YYYY-MM`.
 */
import { test, enforce, only } from 'vest';
import { staticSuite } from './static-suite';

export interface ClassMonthPlanValidationInput {
  month?: unknown;
  quietUntil?: unknown;
  settled?: unknown;
}

function isRealDate(value: unknown): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export const classMonthPlanValidation = staticSuite(
  (data: ClassMonthPlanValidationInput, field?: string | string[]) => {
    only(field);

    test('month', 'Month must be a year and month, like 2027-02', () => {
      enforce(
        typeof data.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(data.month)
      ).isTruthy();
    });

    test('quietUntil', 'Day must be a real date, like 2027-01-11', () => {
      if (data.quietUntil === undefined) return;
      enforce(isRealDate(data.quietUntil)).isTruthy();
    });

    test('settled', 'Settled must be true or false', () => {
      if (data.settled === undefined) return;
      enforce(typeof data.settled === 'boolean').isTruthy();
    });
  }
);

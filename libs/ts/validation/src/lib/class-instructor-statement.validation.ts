/**
 * Class-instructor statement validation
 *
 * Vest suites for the class-instructor payout statement: generating one for
 * an instructor (optionally only up to a chosen day), recording that David
 * paid it, and doing both in one step.
 * @see https://vestjs.dev/
 */
import { test, enforce, only } from 'vest';
import { staticSuite } from './static-suite';
import type { ClassInstructorPaymentMethod } from '@maple/ts/domain';

export interface GenerateClassInstructorStatementInput {
  instructorId?: string;
  /** `YYYY-MM-DD`; optional. */
  throughDate?: string;
}

export interface MarkClassInstructorStatementPaidInput {
  id?: string;
  paidOn?: string;
  paymentMethod?: ClassInstructorPaymentMethod | string;
  paymentReference?: string;
}

export interface RecordClassInstructorPaymentInput
  extends Omit<MarkClassInstructorStatementPaidInput, 'id'> {
  requestId?: string;
  instructorId?: string;
  /** `YYYY-MM-DD`; optional. */
  throughDate?: string;
  expectedTotalCents?: number;
}

/** Long enough that two pages never make the same one; safe as a document id. */
const REQUEST_ID = /^[A-Za-z0-9-]{16,64}$/;
const PAYMENT_METHODS: ClassInstructorPaymentMethod[] = ['payroll', 'bill-pay', 'other'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function isRealDay(value: string): boolean {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// The admin app sends a box left empty as `null`, so "not given" is null or
// undefined in every optional field here.
function throughDateTest(data: { throughDate?: string }): void {
  test('throughDate', 'Through date must be a real date (YYYY-MM-DD)', () => {
    if (data.throughDate == null) return;
    enforce(
      typeof data.throughDate === 'string' &&
        DAY.test(data.throughDate) &&
        isRealDay(data.throughDate)
    ).isTruthy();
  });
}

function paymentTests(data: Omit<MarkClassInstructorStatementPaidInput, 'id'>): void {
  test('paidOn', 'Paid date is required', () => {
    enforce(data.paidOn).isNotBlank();
  });

  test('paidOn', 'Paid date must be a real date (YYYY-MM-DD)', () => {
    if (!data.paidOn) return;
    enforce(DAY.test(data.paidOn) && isRealDay(data.paidOn)).isTruthy();
  });

  test('paymentMethod', 'Choose how it was paid', () => {
    enforce(data.paymentMethod).inside(PAYMENT_METHODS);
  });

  test('paymentReference', 'Reference must be 200 characters or fewer', () => {
    if (data.paymentReference == null) return;
    enforce(data.paymentReference).isString().shorterThanOrEquals(200);
  });
}

export const generateClassInstructorStatementValidation = staticSuite(
  (data: GenerateClassInstructorStatementInput, field?: string | string[]) => {
    only(field);

    test('instructorId', 'Instructor is required', () => {
      enforce(data.instructorId).isNotBlank();
    });

    throughDateTest(data);
  }
);

export const markClassInstructorStatementPaidValidation = staticSuite(
  (data: MarkClassInstructorStatementPaidInput, field?: string | string[]) => {
    only(field);

    test('id', 'Statement is required', () => {
      enforce(data.id).isNotBlank();
    });

    paymentTests(data);
  }
);

export const recordClassInstructorPaymentValidation = staticSuite(
  (data: RecordClassInstructorPaymentInput, field?: string | string[]) => {
    only(field);

    test('requestId', 'Refresh the page and try again', () => {
      enforce(typeof data.requestId === 'string' && REQUEST_ID.test(data.requestId)).isTruthy();
    });

    test('instructorId', 'Instructor is required', () => {
      enforce(data.instructorId).isNotBlank();
    });

    test('expectedTotalCents', 'Amount must be more than zero', () => {
      enforce(
        Number.isInteger(data.expectedTotalCents) && Number(data.expectedTotalCents) > 0
      ).isTruthy();
    });

    throughDateTest(data);
    paymentTests(data);
  }
);

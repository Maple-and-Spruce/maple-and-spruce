import { describe, it, expect } from 'vitest';
import {
  generateClassInstructorStatementValidation,
  markClassInstructorStatementPaidValidation,
  recordClassInstructorPaymentValidation,
} from './class-instructor-statement.validation';

describe('generateClassInstructorStatementValidation', () => {
  it('passes with just an instructor, or with a through date too', () => {
    expect(generateClassInstructorStatementValidation({ instructorId: 'i1' }).isValid()).toBe(true);
    expect(
      generateClassInstructorStatementValidation({ instructorId: 'i1', throughDate: '2026-11-08' }).isValid()
    ).toBe(true);
  });

  it('requires an instructor', () => {
    const result = generateClassInstructorStatementValidation({ throughDate: '2026-11-08' });
    expect(result.getErrors('instructorId')).toContain('Instructor is required');
  });

  it.each(['2026-13-01', '2026-02-30', '2026-11', 'Nov 8', ''])('rejects through date %s', (throughDate) => {
    const result = generateClassInstructorStatementValidation({ instructorId: 'i1', throughDate });
    expect(result.getErrors('throughDate')).toContain('Through date must be a real date (YYYY-MM-DD)');
  });

  it('rejects a through date that is not a string', () => {
    const result = generateClassInstructorStatementValidation({
      instructorId: 'i1',
      throughDate: 20261108 as unknown as string,
    });
    expect(result.hasErrors('throughDate')).toBe(true);
  });
});

describe('markClassInstructorStatementPaidValidation', () => {
  const valid = { id: 's1', paidOn: '2026-11-05', paymentMethod: 'payroll' };

  it('passes a complete payment', () => {
    expect(markClassInstructorStatementPaidValidation(valid).isValid()).toBe(true);
    expect(
      markClassInstructorStatementPaidValidation({
        ...valid,
        paymentMethod: 'bill-pay',
        paymentReference: 'BP-1042',
      }).isValid()
    ).toBe(true);
  });

  it('requires the statement and the date', () => {
    const result = markClassInstructorStatementPaidValidation({ paymentMethod: 'other' });
    expect(result.getErrors('id')).toContain('Statement is required');
    expect(result.getErrors('paidOn')).toContain('Paid date is required');
  });

  it.each(['2026-02-30', '11/05/2026', '2026-11-5'])('rejects paid date %s', (paidOn) => {
    const result = markClassInstructorStatementPaidValidation({ ...valid, paidOn });
    expect(result.getErrors('paidOn')).toContain('Paid date must be a real date (YYYY-MM-DD)');
  });

  it('only accepts payroll, bill pay or other', () => {
    const result = markClassInstructorStatementPaidValidation({ ...valid, paymentMethod: 'venmo' });
    expect(result.getErrors('paymentMethod')).toContain('Choose how it was paid');
  });

  it('caps the reference length', () => {
    const result = markClassInstructorStatementPaidValidation({
      ...valid,
      paymentReference: 'x'.repeat(201),
    });
    expect(result.getErrors('paymentReference')).toHaveLength(1);
  });

  it('validates a single field', () => {
    const result = markClassInstructorStatementPaidValidation({ paymentMethod: 'venmo' }, 'paidOn');
    expect(result.getErrors('paymentMethod')).toEqual([]);
  });
});

describe('recordClassInstructorPaymentValidation', () => {
  const valid = {
    requestId: '0f3b1c52-7a51-4c1e-9d7a-2f6f0c1b9e11',
    instructorId: 'i1',
    expectedTotalCents: 39000,
    paidOn: '2026-11-22',
    paymentMethod: 'payroll',
  };
  const errors = (overrides: object) =>
    Object.keys(recordClassInstructorPaymentValidation({ ...valid, ...overrides }).getErrors());

  it('passes with the least it needs, and with everything', () => {
    expect(errors({})).toEqual([]);
    expect(errors({ throughDate: '2026-11-21', paymentReference: 'PR-1' })).toEqual([]);
  });

  it('accepts boxes left empty, which the admin app sends as null', () => {
    const empty = { throughDate: null, paymentReference: null };
    expect(errors(empty)).toEqual([]);
    expect(
      markClassInstructorStatementPaidValidation({
        id: 's1',
        paidOn: '2026-11-22',
        paymentMethod: 'payroll',
        paymentReference: null as unknown as string,
      }).hasErrors()
    ).toBe(false);
  });

  it.each([
    ['requestId', { requestId: undefined }],
    // It becomes a document id, so nothing that could be a path.
    ['requestId', { requestId: 'aaaaaaaaaaaaaaaa/b' }],
    ['requestId', { requestId: 'short' }],
    ['instructorId', { instructorId: '' }],
    ['expectedTotalCents', { expectedTotalCents: 0 }],
    ['expectedTotalCents', { expectedTotalCents: 390.5 }],
    ['expectedTotalCents', { expectedTotalCents: undefined }],
    ['throughDate', { throughDate: '2026-02-30' }],
    ['paidOn', { paidOn: '' }],
    ['paymentMethod', { paymentMethod: 'venmo' }],
  ])('rejects a bad %s', (field, overrides) => {
    expect(errors(overrides)).toEqual([field]);
  });
});

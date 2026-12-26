import { describe, it, expect } from 'vitest';
import type { Class } from './class';
import {
  classSeatBreakdown,
  instructorPayoutDue,
  instructorPayoutEmail,
  payoutMemo,
} from './class-instructor-payment';
import type { ClassInstructorStatement, StatementClassLine } from './class-instructor-payout';
import type { Registration } from './registration';

const SESSION = new Date('2026-11-08T19:00:00Z');

const wreaths = {
  id: 'class-wreath',
  name: 'Evergreen Wreaths',
  sessions: [{ dateTime: SESSION }],
  durationMinutes: 120,
} as unknown as Class;

function line(overrides: Partial<StatementClassLine> = {}): StatementClassLine {
  return {
    classId: 'class-wreath',
    className: 'Evergreen Wreaths',
    totalSessions: 1,
    sessions: [{ index: 0, at: SESSION }],
    includesEarlierMonths: false,
    headcount: 3,
    registrationIds: ['paid'],
    grossCents: 19500,
    shareCents: 14625,
    ...overrides,
  };
}

function reg(id: string, overrides: Partial<Registration> = {}): Registration {
  return {
    id,
    classId: 'class-wreath',
    customerName: 'Test Student',
    quantity: 1,
    subtotalCents: 6500,
    status: 'confirmed',
    squarePaymentId: `pay-${id}`,
    ...overrides,
  } as Registration;
}

describe('classSeatBreakdown', () => {
  it('says why each seat is in or out, counting seats rather than registrations', () => {
    const registrations = [
      reg('paid', { quantity: 2 }),
      reg('kept', { status: 'cancelled' }),
      reg('comp', { subtotalCents: 0, squarePaymentId: undefined }),
      reg('refunded', { status: 'refunded', quantity: 2 }),
      reg('cancelled-refunded', { status: 'cancelled', refundedAt: SESSION }),
      reg('moved-away', { status: 'cancelled', movedToRegistrationId: 'other' }),
      reg('declined', { status: 'cancelled', squarePaymentId: undefined }),
      reg('checking-out', { status: 'pending', squarePaymentId: undefined }),
      reg('earlier'),
      reg('held', { status: 'pending' }),
    ];
    expect(
      classSeatBreakdown(
        wreaths,
        line({ registrationIds: ['paid', 'kept', 'comp'] }),
        registrations
      )
    ).toEqual({
      free: 1,
      cancelledKept: 1,
      refunded: 3,
      neverPaid: 2,
      moved: 1,
      cancelled: 1,
      onAnotherStatement: 1,
    });
  });

  it('looks only at the hours on the line for a private-hours class, by group size', () => {
    const later = new Date('2026-11-08T21:00:00Z');
    const hours = {
      ...wreaths,
      format: 'privateHours',
      sessions: [{ dateTime: SESSION }, { dateTime: later }],
    } as unknown as Class;
    const result = classSeatBreakdown(hours, line({ totalSessions: 2 }), [
      reg('paid', { slotStart: SESSION, groupSize: 4, subtotalCents: 0 }),
      reg('other-hour', { slotStart: later, status: 'refunded' }),
      reg('no-hour', { status: 'refunded' }),
    ]);
    expect(result).toMatchObject({ free: 4, refunded: 0, onAnotherStatement: 0 });
  });
});

describe('payoutMemo', () => {
  it('names each class with the studio day it was held', () => {
    // 1 AM UTC on the 22nd is still the 21st in the studio.
    const evening = { index: 0, at: new Date('2026-11-22T01:00:00Z') };
    expect(
      payoutMemo({
        classes: [line(), line({ className: 'Felted Ornaments', sessions: [evening] })],
        adjustments: [],
      })
    ).toBe('Evergreen Wreaths (Nov 8); Felted Ornaments (Nov 21)');
  });

  it('mentions a refund that was taken off', () => {
    expect(
      payoutMemo({
        classes: [line()],
        adjustments: [
          { kind: 'refund', registrationId: 'r', classId: 'c', className: 'Clay', shareCents: -4000 },
        ],
      })
    ).toBe('Evergreen Wreaths (Nov 8); less refund, Clay');
  });

  it('says a seat moved to another class was moved, not refunded', () => {
    expect(
      payoutMemo({
        classes: [],
        adjustments: [
          { kind: 'moved', registrationId: 'r', classId: 'c', className: 'Clay', shareCents: -4000 },
        ],
      })
    ).toBe('less moved registration, Clay');
  });
});

describe('instructorPayoutEmail', () => {
  const statement = {
    id: 'stmt-1',
    instructorName: 'Fern Alder',
    classes: [line(), line({ className: 'Felting', headcount: 1, shareCents: 123450 })],
    adjustments: [
      { kind: 'refund', registrationId: 'r', classId: 'c', className: 'Clay', shareCents: -4000 },
    ],
    totalOwedCents: 134075,
    paidOn: '2026-11-11',
    paymentMethod: 'payroll',
  } as unknown as ClassInstructorStatement;

  it('carries classes, seats, shares, total, day and method, and nothing about students', () => {
    expect(instructorPayoutEmail(statement)).toEqual({
      instructorName: 'Fern Alder',
      classes: [
        { className: 'Evergreen Wreaths', dates: 'Nov 8', seats: 3, oneSeat: false, share: '$146.25' },
        { className: 'Felting', dates: 'Nov 8', seats: 1, oneSeat: true, share: '$1,234.50' },
      ],
      adjustments: [{ className: 'Clay', amount: '-$40.00', moved: false }],
      total: '$1,340.75',
      paidOn: 'November 11, 2026',
      paymentMethod: 'Square Payroll',
    });
  });

  it('leaves the payment details blank on a statement that has none', () => {
    expect(
      instructorPayoutEmail({ ...statement, paidOn: undefined, paymentMethod: undefined })
    ).toMatchObject({ paidOn: '', paymentMethod: '' });
  });
});

describe('instructorPayoutDue', () => {
  const input = { instructorId: 'i', instructorName: 'Fern Alder', owedCents: 14625 };

  it('spans the unpaid sessions and names each class once', () => {
    const later = new Date('2026-11-15T19:00:00Z');
    expect(
      instructorPayoutDue({ ...input, lines: [line({ sessions: [{ index: 1, at: later }] }), line()] })
    ).toEqual({ ...input, classNames: ['Evergreen Wreaths'], firstSessionAt: SESSION, lastSessionAt: later });
  });

  it('is nothing when nothing is owed', () => {
    expect(instructorPayoutDue({ ...input, owedCents: 0, lines: [line()] })).toBeUndefined();
    expect(instructorPayoutDue({ ...input, owedCents: -100, lines: [line()] })).toBeUndefined();
    expect(instructorPayoutDue({ ...input, lines: [] })).toBeUndefined();
  });
});

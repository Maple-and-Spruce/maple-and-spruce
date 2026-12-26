/**
 * The words and small sums around paying a class instructor: which seats an
 * amount counts, the memo for the payroll run, the summary email, and the
 * Home Inbox's "ready to pay" row.
 *
 * The amounts themselves come from `class-instructor-payout.ts`. Nothing here
 * recomputes a share.
 */
import type { Class } from './class';
import { isPrivateHoursClass } from './class';
import {
  CLASS_INSTRUCTOR_PAYMENT_METHOD_LABELS,
  registrationEarnsInstructorShare,
  type ClassInstructorStatement,
  type StatementAdjustment,
  type StatementClassLine,
} from './class-instructor-payout';
import type { Registration } from './registration';
import { isMovedAway } from './registration-move';

const STUDIO_TIME_ZONE = 'America/New_York';

// ── Seats ─────────────────────────────────────────────────────────────

/**
 * How a class's roster becomes the seats an instructor is paid for, so the
 * roster doesn't have to be recounted by hand. In seats, not registrations.
 */
export interface ClassSeatBreakdown {
  /** Counted, but the student paid nothing for the class. */
  free: number;
  /** Counted: cancelled without a refund, so M&S kept the money. */
  cancelledKept: number;
  /** Left out: refunded. */
  refunded: number;
  /** Left out: checkout never took a payment. */
  neverPaid: number;
  /** Left out: moved to another class, which has the payment now. */
  moved: number;
  /** Left out for any other reason (cancelled, and not earning a share). */
  cancelled: number;
  /** Earns a share, but it is on another statement already. */
  onAnotherStatement: number;
}

/** The seats behind one class line, and the ones it leaves out. */
export function classSeatBreakdown(
  classEntity: Class,
  line: StatementClassLine,
  registrations: ReadonlyArray<Registration>
): ClassSeatBreakdown {
  const breakdown: ClassSeatBreakdown = {
    free: 0,
    cancelledKept: 0,
    refunded: 0,
    neverPaid: 0,
    moved: 0,
    cancelled: 0,
    onAnotherStatement: 0,
  };
  const privateHours = isPrivateHoursClass(classEntity);
  const counted = new Set(line.registrationIds);
  const heldAt = new Set(line.sessions.map((s) => s.at.getTime()));

  for (const registration of registrations) {
    // A private hour is its own group: only the hours on this line matter.
    if (
      privateHours &&
      !(registration.slotStart && heldAt.has(new Date(registration.slotStart).getTime()))
    ) {
      continue;
    }
    const seats = privateHours
      ? registration.groupSize ?? registration.quantity
      : registration.quantity;

    if (counted.has(registration.id)) {
      if (registration.subtotalCents === 0) breakdown.free += seats;
      if (registration.status === 'cancelled') breakdown.cancelledKept += seats;
    } else if (isMovedAway(registration)) {
      breakdown.moved += seats;
    } else if (registrationEarnsInstructorShare(registration)) {
      breakdown.onAnotherStatement += seats;
    } else if (registration.status === 'refunded' || registration.refundedAt) {
      breakdown.refunded += seats;
    } else if (!registration.squarePaymentId) {
      breakdown.neverPaid += seats;
    } else {
      breakdown.cancelled += seats;
    }
  }
  return breakdown;
}

// ── Words ─────────────────────────────────────────────────────────────

function dollars(cents: number): string {
  const amount = (Math.abs(cents) / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });
  return cents < 0 ? `-${amount}` : amount;
}

function sessionDates(line: StatementClassLine): string {
  return line.sessions
    .map((s) =>
      s.at.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: STUDIO_TIME_ZONE,
      })
    )
    .join(', ');
}

/** The memo to paste into Square Payroll: "Evergreen Wreaths (Nov 8)". */
export function payoutMemo(statement: {
  classes: StatementClassLine[];
  adjustments: StatementAdjustment[];
}): string {
  return [
    ...statement.classes.map((line) => `${line.className} (${sessionDates(line)})`),
    ...statement.adjustments.map((a) => `less ${a.kind === 'moved' ? 'moved registration' : 'refund'}, ${a.className}`),
  ].join('; ');
}

/** What the `instructor-payout-paid` email template is given. No student names. */
export interface InstructorPayoutEmail extends Record<string, unknown> {
  instructorName: string;
  classes: {
    className: string;
    dates: string;
    seats: number;
    /** "1 seat", not "1 seats". */
    oneSeat: boolean;
    share: string;
  }[];
  adjustments: {
    className: string;
    amount: string;
    /** Moved to another class rather than refunded. */
    moved: boolean;
  }[];
  total: string;
  paidOn: string;
  paymentMethod: string;
}

/** The summary an instructor is emailed once a statement is marked paid. */
export function instructorPayoutEmail(
  statement: ClassInstructorStatement
): InstructorPayoutEmail {
  return {
    instructorName: statement.instructorName,
    classes: statement.classes.map((line) => ({
      className: line.className,
      dates: sessionDates(line),
      seats: line.headcount,
      oneSeat: line.headcount === 1,
      share: dollars(line.shareCents),
    })),
    adjustments: statement.adjustments.map((a) => ({
      className: a.className,
      amount: dollars(a.shareCents),
      moved: a.kind === 'moved',
    })),
    total: dollars(statement.totalOwedCents),
    // A calendar day, so it is read back in UTC with no timezone shift.
    paidOn: statement.paidOn
      ? new Date(`${statement.paidOn}T00:00:00Z`).toLocaleDateString('en-US', {
          month: 'long',
          day: 'numeric',
          year: 'numeric',
          timeZone: 'UTC',
        })
      : '',
    paymentMethod: statement.paymentMethod
      ? CLASS_INSTRUCTOR_PAYMENT_METHOD_LABELS[statement.paymentMethod]
      : '',
  };
}

/** What became of the summary email when a payment was recorded. */
export type PayoutEmailOutcome =
  /** The box was unticked. */
  | 'not-requested'
  | 'queued'
  /** An earlier try already queued it; it is never sent twice. */
  | 'already-queued'
  /** The instructor has no email address. */
  | 'no-address'
  /** The payment is recorded, but the email could not be queued. */
  | 'failed';

// ── Ready to pay ──────────────────────────────────────────────────────

/** The page where class instructors are paid. */
export const CLASS_INSTRUCTOR_PAYOUTS_PATH = '/payouts?tab=classes';

/** A contract instructor who is owed money for finished classes. */
export interface InstructorPayoutDue {
  instructorId: string;
  instructorName: string;
  /** "Owed" on the payouts page: unclaimed sessions plus pending statements. */
  owedCents: number;
  /** The classes it is for. */
  classNames: string[];
  /** The earliest and latest unpaid sessions. */
  firstSessionAt: Date;
  lastSessionAt: Date;
}

/**
 * Sum one instructor's unpaid class lines into a row, or nothing when there
 * is no money to pay.
 */
export function instructorPayoutDue(input: {
  instructorId: string;
  instructorName: string;
  owedCents: number;
  lines: ReadonlyArray<StatementClassLine>;
}): InstructorPayoutDue | undefined {
  const times = input.lines.flatMap((line) => line.sessions.map((s) => s.at.getTime()));
  if (input.owedCents <= 0 || times.length === 0) return undefined;
  return {
    instructorId: input.instructorId,
    instructorName: input.instructorName,
    owedCents: input.owedCents,
    classNames: [...new Set(input.lines.map((line) => line.className))],
    firstSessionAt: new Date(Math.min(...times)),
    lastSessionAt: new Date(Math.max(...times)),
  };
}

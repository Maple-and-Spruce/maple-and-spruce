/**
 * The Home dashboard's Inbox (#235).
 *
 * One row per thing someone has to do, studio-wide, for Katie and Nathan to
 * work between lessons. The rule that shapes everything here: **an item
 * disappears on its own once it is resolved**, and nothing old or useless gets
 * in. An inbox that fills with things nobody can act on stops being read, so
 * each kind carries its own freshness rule:
 *
 *  - a lesson inquiry is listed while it is `new` and no older than
 *    `INBOX_INQUIRY_MAX_AGE_DAYS`; older `new` ones fold into one summary row
 *  - a failed lesson charge is listed until it is retried, waived or cancelled
 *  - Craft Club: a `past_due` member and a `requested` one
 *  - an unsigned agreement only for a class meeting within
 *    `INBOX_AGREEMENT_WINDOW_DAYS`, one row per class
 *  - needs-attention rows, with taught-but-unbilled and blockless lessons
 *    limited to the last `INBOX_LESSON_LOOKBACK_DAYS`
 *  - pending inventory sync conflicts, as one row
 *  - staff hours waiting for approval, as one row; it leaves once every shift
 *    is approved, and comes back when another is entered
 *  - a class registration refunded in part (in the Square dashboard) while
 *    the student stays enrolled, for `INBOX_REFUND_LOOKBACK_DAYS`
 *  - a Square refund on a sale that included a class but could not be pinned
 *    on it (a POS sale), for `INBOX_REFUND_LOOKBACK_DAYS`
 *  - a contract instructor not cleared to teach, only while their next class
 *    meets within `INBOX_INSTRUCTOR_READINESS_WINDOW_DAYS`
 *  - a published class below its minimum enrollment, only while its first
 *    session is within `INBOX_UNDER_MINIMUM_WINDOW_DAYS`; it leaves once
 *    enough seats are confirmed or the class stops being published
 *  - a note a customer left on a class registration, or accommodations a
 *    family gave on a Music Together one, made within
 *    `INBOX_NOTE_LOOKBACK_DAYS`; it leaves when someone marks it done or the
 *    registration is cancelled
 *  - a class category with past waitlisters to tell about its open classes,
 *    one row each; it leaves once they are emailed or the classes fill
 *  - a contract instructor owed for classes they have finished teaching, one
 *    row each with the payouts page's amount; it leaves once they are paid
 *  - a draft class two to five weeks away, a published class filling slowly, and
 *    a full class enough people are waiting for (`class-planning.ts`); each
 *    leaves when it is published, fills, or its window passes
 *
 * Anything else still here after `INBOX_AUTO_CLEAR_DAYS` clears itself
 * (`sortOutInbox`), except money someone owes or is owed, which stays until it
 * is settled, and items with a deadline, which leave with it.
 *
 * Anything else still here after `INBOX_AUTO_CLEAR_DAYS` clears itself
 * (`sortOutInbox`), except money someone owes or is owed, which stays until it
 * is settled, and items with a deadline, which leave with it.
 *
 * "Mark done" hides an item for everyone. It is keyed on the item's `key`,
 * which starts with the kind and names the record **and** the state that made
 * it actionable, so a new
 * failure on the same charge is a new key and comes back (`dismissedKeys`).
 *
 * Everything here is pure and takes `now`, so the rules are tested without
 * Firestore and the server and the spec agree on one definition each.
 */
import type { AgreementRequest } from './agreement-request';
import type { CraftClubMember } from './craft-club-member';
import { isLessonInquiryStale } from './lesson-inquiry';
import type { LessonInquiry } from './lesson-inquiry';
import type { LessonScheduledCharge } from './lesson-scheduled-charge';
import type { MusicTogetherRegistration } from './music-together-registration';
import { DEFAULT_LESSON_TIME_ZONE } from './lesson-block';
import type { NeedsAttentionGroup, NeedsAttentionKind } from './needs-attention';
import { hasOpenPartialRefund, hasOpenRefundReview } from './registration';
import type { Registration } from './registration';
import {
  formatFreeCancellationDeadline,
  hasOpenCancellationRequest,
} from './free-cancellation';
import {
  classesWantedAgain,
  firstSessionOf,
  slowClasses,
  slowWindowOf,
  waitingDrafts,
  WAITING_DRAFT_DAYS,
} from './class-planning';
import { classEditHref } from './class';
import type { Class } from './class';
import { CLASS_INSTRUCTOR_PAYOUTS_PATH } from './class-instructor-payment';
import type { InstructorPayoutDue } from './class-instructor-payment';
import { WAITLIST_FOLLOW_UP_PATH } from './waitlist-follow-up';
import type { WaitlistFollowUp } from './waitlist-follow-up';
import { zonedDateKey } from './schedule-format';
import { formatWorkMinutes, totalWorkShiftMinutes } from './work-shift';
import type { WorkShift } from './work-shift';
import {
  describeMissingReadiness,
  instructorEditHref,
  type InstructorNotReadyToTeach,
} from './instructor';

export type InboxItemKind =
  | 'lesson-inquiry'
  | 'lesson-inquiries-older'
  | 'charge-failed'
  | 'craft-club-past-due'
  | 'craft-club-requested'
  | 'agreement-unsigned'
  | 'sync-conflicts'
  | 'staff-hours'
  | 'refund-partial'
  | 'refund-review'
  | 'cancellation-request'
  | 'instructor-not-ready'
  | 'class-under-minimum'
  | 'registration-note'
  | 'waitlist-follow-up'
  | 'instructor-payout'
  | 'class-draft'
  | 'class-slow'
  | 'class-wanted'
  | NeedsAttentionKind;

/**
 * The eyebrow over each row, and the kind in a row's accessible name. Kept to a
 * word or two: the eyebrow shares one line with the age, and at the two-column
 * width a longer label was cut to "INVOICE OVERD…". The title and detail carry
 * the rest.
 */
export const INBOX_KIND_LABELS: Record<InboxItemKind, string> = {
  'lesson-inquiry': 'Inquiry',
  'lesson-inquiries-older': 'Inquiries',
  'charge-failed': 'Charge failed',
  'craft-club-past-due': 'Craft Club',
  'craft-club-requested': 'Craft Club',
  'agreement-unsigned': 'Unsigned',
  'sync-conflicts': 'Sync',
  'staff-hours': 'Hours',
  'refund-partial': 'Part refund',
  'refund-review': 'Check refund',
  'cancellation-request': 'Cancel request',
  'instructor-not-ready': 'Not cleared',
  'class-under-minimum': 'Under minimum',
  'registration-note': 'Note',
  'waitlist-follow-up': 'Waitlist',
  'instructor-payout': 'Ready to pay',
  'class-draft': 'Not published',
  'class-slow': 'Filling slowly',
  'class-wanted': 'Waitlist',
  'lesson-unbilled': 'Not billed',
  'invoice-overdue': 'Overdue',
  'invoice-sync-failed': 'Check Square',
  'hope-unsubmitted': 'Hope claim',
  'lesson-unattributed': 'No block',
};

export interface InboxItem {
  /**
   * The record plus the state that made it actionable, e.g.
   * `charge-failed:<chargeId>:<failedAtMs>`. Dismissals are stored by this.
   */
  key: string;
  kind: InboxItemKind;
  title: string;
  detail?: string;
  /** The page where the item is resolved. */
  href: string;
  /** The verb on the row's button: "Reply", "Retry charge", … */
  actionLabel: string;
  /** ISO: when it became something to do. Drives the row's age. */
  occurredAt: string;
  /** ISO: when it must be done by, for a deadline (an agreement's class). */
  dueAt?: string;
  /** Stale, failed or due soon: drawn in clay and sorted first. */
  urgent: boolean;
}

/** A `new` inquiry older than this is summarised, not listed one by one. */
export const INBOX_INQUIRY_MAX_AGE_DAYS = 30;
/** Unsigned agreements surface for classes meeting within this many days. */
export const INBOX_AGREEMENT_WINDOW_DAYS = 7;
/** …and are urgent when the class is within this many hours. */
export const INBOX_AGREEMENT_URGENT_HOURS = 48;
/**
 * An uncleared contract instructor surfaces once their next class is this
 * close. Wider than the agreement window: a background check or payroll
 * onboarding takes days, so a week's notice is already late.
 */
export const INBOX_INSTRUCTOR_READINESS_WINDOW_DAYS = 14;
/** …and is urgent inside this many days. */
export const INBOX_INSTRUCTOR_READINESS_URGENT_DAYS = 7;
/**
 * A published class under its minimum enrollment surfaces once its first
 * session is this close: the same week's notice as the email to staff.
 */
export const INBOX_UNDER_MINIMUM_WINDOW_DAYS = 7;
/** …and is urgent inside this many days. */
export const INBOX_UNDER_MINIMUM_URGENT_DAYS = 3;
/** Unbilled and blockless lessons older than this are not chased here. */
export const INBOX_LESSON_LOOKBACK_DAYS = 14;
/** A partial refund older than this is not chased here. */
export const INBOX_REFUND_LOOKBACK_DAYS = 90;
/**
 * A customer note on a registration made longer ago than this is not listed.
 * Long enough to cover a week away from the portal; a class signed up for
 * months out still has its note on the roster.
 */
export const INBOX_NOTE_LOOKBACK_DAYS = 30;
/** An item nobody acted on for this long clears itself. */
export const INBOX_AUTO_CLEAR_DAYS = 45;
/** The inbox page's Done list goes back this far. */
export const INBOX_DONE_DAYS = 45;
/**
 * Money someone owes or is owed, and customers waiting on a refund. These stay
 * until settled: clearing one would lose the money, not the clutter. The two
 * refund checks keep their own `INBOX_REFUND_LOOKBACK_DAYS`.
 */
const KEPT_UNTIL_SETTLED: ReadonlySet<InboxItemKind> = new Set<InboxItemKind>([
  'charge-failed',
  'craft-club-past-due',
  'invoice-overdue',
  'invoice-sync-failed',
  'lesson-unbilled',
  'hope-unsubmitted',
  'instructor-payout',
  'staff-hours',
  'cancellation-request',
  'refund-partial',
  'refund-review',
]);
/** Characters of a note shown on its row; the full text is on the roster. */
export const INBOX_NOTE_EXCERPT_LENGTH = 90;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

export interface InboxClass {
  id: string;
  name: string;
  sessions: ReadonlyArray<{ dateTime: Date }>;
}

/** A class the under-minimum check reads. */
export interface InboxMinimumClass extends InboxClass {
  status: string;
  minimumEnrollment?: number | null;
}

export interface InboxSources {
  now: Date;
  /** Any inquiries; only `new` ones are used. */
  inquiries: ReadonlyArray<
    Pick<
      LessonInquiry,
      | 'id'
      | 'status'
      | 'submittedAt'
      | 'contactName'
      | 'interest'
      | 'studentAge'
      | 'formName'
    >
  >;
  /** Any lesson charges; only `failed` ones are used. */
  charges: ReadonlyArray<
    Pick<
      LessonScheduledCharge,
      | 'id'
      | 'status'
      | 'studentId'
      | 'amountCents'
      | 'lastError'
      | 'resolvedAt'
      | 'updatedAt'
    >
  >;
  studentNames: ReadonlyMap<string, string>;
  /** Each student's next non-cancelled lesson, if any. */
  nextLessonAt: ReadonlyMap<string, Date>;
  craftClubMembers: ReadonlyArray<
    Pick<
      CraftClubMember,
      'id' | 'status' | 'name' | 'email' | 'createdAt' | 'updatedAt'
    >
  >;
  /** Any agreement requests; only `pending` ones with a class are used. */
  agreementRequests: ReadonlyArray<
    Pick<AgreementRequest, 'id' | 'status' | 'classId' | 'createdAt'>
  >;
  /** The classes those requests name. */
  classes: ReadonlyArray<InboxClass>;
  needsAttention: ReadonlyArray<NeedsAttentionGroup>;
  /** Pending sync conflicts. */
  syncConflicts: ReadonlyArray<{ detectedAt: Date }>;
  /** Staff shifts not yet approved. */
  openWorkShifts: ReadonlyArray<
    Pick<WorkShift, 'updatedAt' | 'startTime' | 'endTime'>
  >;
  /**
   * Registrations with any money refunded; only open partial refunds are
   * used. Their class names come from `classes`.
   */
  refundedRegistrations: ReadonlyArray<
    Pick<
      Registration,
      | 'id'
      | 'classId'
      | 'customerName'
      | 'status'
      | 'pricePaidCents'
      | 'refundedAmountCents'
      | 'lastRefundAt'
      | 'updatedAt'
    >
  >;
  /**
   * Registrations with a Square refund flagged for review; only open ones
   * (still enrolled, flagged within the lookback) are used.
   */
  refundReviews: ReadonlyArray<
    Pick<
      Registration,
      | 'id'
      | 'classId'
      | 'customerName'
      | 'status'
      | 'refundReviewAt'
      | 'refundReviewAmountCents'
      | 'refundReviewId'
    >
  >;
  /**
   * Registrations whose customer asked to cancel on the website's cancel
   * page; only open ones (still confirmed) are used. Each carries the free
   * cancellation deadline that applied when they asked.
   */
  cancellationRequests: ReadonlyArray<
    Pick<
      Registration,
      | 'id'
      | 'classId'
      | 'customerName'
      | 'confirmationNumber'
      | 'status'
      | 'cancellationRequestedAt'
    > & { freeCancellationUntil?: Date }
  >;
  /** Contract instructors not cleared to teach who have a class coming up. */
  instructorsNotReady: ReadonlyArray<InstructorNotReadyToTeach>;
  /**
   * Classes that may be under their minimum (see `classesForMinimumCheck`),
   * with the confirmed seats each has, summed by quantity.
   */
  minimumClasses: ReadonlyArray<InboxMinimumClass>;
  confirmedSeats: ReadonlyMap<string, number>;
  /**
   * Class registrations made since `INBOX_NOTE_LOOKBACK_DAYS` ago; only
   * those with a note and a seat still held are used. Their class names come
   * from `classes`.
   */
  notedRegistrations: ReadonlyArray<
    Pick<
      Registration,
      'id' | 'classId' | 'customerName' | 'status' | 'notes' | 'createdAt'
    >
  >;
  /**
   * Music Together registrations made since the same cutoff; only those with
   * accommodations and not cancelled are used. (Their `notes` field is
   * written by the system, not the family, so it is not listed.)
   */
  notedMusicTogetherRegistrations: ReadonlyArray<
    Pick<
      MusicTogetherRegistration,
      | 'id'
      | 'sectionId'
      | 'adultFirstName'
      | 'adultLastName'
      | 'status'
      | 'accommodations'
      | 'createdAt'
    >
  >;
  /** Music Together section names, by id. */
  sectionNames: ReadonlyMap<string, string>;
  /** Categories with waitlisters to email (`buildWaitlistFollowUps`). */
  waitlistFollowUps: ReadonlyArray<WaitlistFollowUp>;
  /** Classes still to come, drafts included, for the calendar's own to-dos. */
  calendarClasses: ReadonlyArray<Class>;
  /** Seats held (paid or checking out), for the classes `calendarSeatChecks` names. */
  heldSeats: ReadonlyMap<string, number>;
  /** People waiting, by class. */
  waitlistCounts: ReadonlyMap<string, number>;
  /** Contract instructors owed for finished classes, as the payouts page has it. */
  instructorPayoutsDue: ReadonlyArray<InstructorPayoutDue>;
  /** Shop timezone for day words and clock times. */
  timeZone?: string;
}

function ms(d: Date): number {
  return d.getTime();
}

function formatCents(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

function clock(d: Date, timeZone: string): string {
  return d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  });
}

function shortDate(d: Date, timeZone: string): string {
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone,
  });
}

/** Calendar days from `now` to `when`, in the shop timezone. */
function dayOffset(when: Date, now: Date, timeZone: string): number {
  const a = Date.parse(zonedDateKey(now, timeZone));
  const b = Date.parse(zonedDateKey(when, timeZone));
  return Math.round((b - a) / DAY_MS);
}

/** "tonight's", "today's", "tomorrow's", else "Saturday's". */
function possessiveDay(when: Date, now: Date, timeZone: string): string {
  const offset = dayOffset(when, now, timeZone);
  if (offset === 0) {
    const hour = Number(
      when.toLocaleString('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone })
    );
    return hour >= 17 ? 'tonight’s' : 'today’s';
  }
  if (offset === 1) return 'tomorrow’s';
  return `${when.toLocaleDateString('en-US', { weekday: 'long', timeZone })}’s`;
}

/** The first line of an error, clipped: details are on the student page. */
function shortError(error: string | undefined): string {
  const line = (error ?? '').split('\n')[0].trim();
  if (!line) return 'Charge failed';
  return line.length > 60 ? `${line.slice(0, 57)}…` : line;
}

function inquiryItems(sources: InboxSources, tz: string): InboxItem[] {
  const { now } = sources;
  const cutoff = ms(now) - INBOX_INQUIRY_MAX_AGE_DAYS * DAY_MS;
  const open = sources.inquiries.filter((i) => i.status === 'new');
  const recent = open.filter((i) => ms(i.submittedAt) >= cutoff);
  const clearedBefore = ms(now) - INBOX_AUTO_CLEAR_DAYS * DAY_MS;
  const older = open.filter(
    (i) => ms(i.submittedAt) < cutoff && ms(i.submittedAt) >= clearedBefore
  );

  const items: InboxItem[] = recent.map((inquiry) => ({
    key: `lesson-inquiry:${inquiry.id}`,
    kind: 'lesson-inquiry',
    title: inquiry.contactName || 'Unnamed inquiry',
    detail:
      [
        inquiry.interest,
        inquiry.studentAge !== undefined ? `age ${inquiry.studentAge}` : undefined,
        inquiry.formName,
      ]
        .filter(Boolean)
        .join(' · ') || undefined,
    href: '/leads',
    actionLabel: 'Reply',
    occurredAt: inquiry.submittedAt.toISOString(),
    urgent: isLessonInquiryStale(inquiry, now),
  }));

  if (older.length > 0) {
    const sorted = [...older].sort((a, b) => ms(a.submittedAt) - ms(b.submittedAt));
    const oldest = sorted[0];
    const newest = sorted[sorted.length - 1];
    items.push({
      // A further inquiry crossing the 30-day line changes both parts.
      key: `lesson-inquiries-older:${older.length}:${newest.id}`,
      kind: 'lesson-inquiries-older',
      title: `${older.length} older ${older.length === 1 ? 'inquiry' : 'inquiries'} never contacted`,
      detail: `Oldest from ${shortDate(oldest.submittedAt, tz)}`,
      href: '/leads',
      actionLabel: 'Review',
      occurredAt: newest.submittedAt.toISOString(),
      urgent: false,
    });
  }
  return items;
}

function chargeItems(sources: InboxSources, tz: string): InboxItem[] {
  return sources.charges
    .filter((c) => c.status === 'failed')
    .map((charge) => {
      const failedAt = charge.resolvedAt ?? charge.updatedAt;
      const name = sources.studentNames.get(charge.studentId) ?? 'Unknown student';
      const next = sources.nextLessonAt.get(charge.studentId);
      let nextText: string | undefined;
      if (next && dayOffset(next, sources.now, tz) === 0) {
        nextText = `lesson today at ${clock(next, tz)}`;
      } else if (next) {
        nextText = `next lesson ${shortDate(next, tz)}`;
      }
      return {
        key: `charge-failed:${charge.id}:${ms(failedAt)}`,
        kind: 'charge-failed' as const,
        title: `${name} · ${formatCents(charge.amountCents)}`,
        detail: [shortError(charge.lastError), nextText].filter(Boolean).join(' · '),
        // The student page is where a failed charge is retried.
        href: `/students/${charge.studentId}`,
        actionLabel: 'Retry charge',
        occurredAt: failedAt.toISOString(),
        urgent: true,
      };
    });
}

function craftClubItems(sources: InboxSources): InboxItem[] {
  const items: InboxItem[] = [];
  for (const member of sources.craftClubMembers) {
    const who = member.name?.trim() || member.email;
    if (member.status === 'past_due') {
      items.push({
        // Square flipping a member to past_due stamps updatedAt, so a later
        // failure after a recovery is a new key.
        key: `craft-club-past-due:${member.id}:${ms(member.updatedAt)}`,
        kind: 'craft-club-past-due',
        title: who,
        detail: 'Craft Club payment failed',
        href: '/craft-club',
        actionLabel: 'Review',
        occurredAt: member.updatedAt.toISOString(),
        urgent: false,
      });
    } else if (member.status === 'requested') {
      items.push({
        key: `craft-club-requested:${member.id}`,
        kind: 'craft-club-requested',
        title: who,
        detail: 'Wants to join Craft Club',
        href: '/craft-club',
        actionLabel: 'Review',
        occurredAt: member.createdAt.toISOString(),
        urgent: false,
      });
    }
  }
  return items;
}

/** A class's next session at or after `now`, if it has one. */
export function nextSessionAt(
  cls: Pick<InboxClass, 'sessions'>,
  now: Date
): Date | undefined {
  let best: Date | undefined;
  for (const s of cls.sessions) {
    const at = new Date(s.dateTime);
    if (ms(at) < ms(now)) continue;
    if (!best || ms(at) < ms(best)) best = at;
  }
  return best;
}

function agreementItems(sources: InboxSources, tz: string): InboxItem[] {
  const { now } = sources;
  const classById = new Map(sources.classes.map((c) => [c.id, c]));
  const byClass = new Map<string, Array<Pick<AgreementRequest, 'createdAt'>>>();
  for (const request of sources.agreementRequests) {
    if (request.status !== 'pending' || !request.classId) continue;
    const list = byClass.get(request.classId) ?? [];
    list.push(request);
    byClass.set(request.classId, list);
  }

  const items: InboxItem[] = [];
  for (const [classId, requests] of byClass) {
    const cls = classById.get(classId);
    if (!cls) continue;
    const session = nextSessionAt(cls, now);
    if (!session) continue;
    const until = ms(session) - ms(now);
    if (until > INBOX_AGREEMENT_WINDOW_DAYS * DAY_MS) continue;
    const latest = Math.max(...requests.map((r) => ms(r.createdAt)));
    items.push({
      // A newly pending request changes the key; a signature does not.
      key: `agreement-unsigned:${classId}:${ms(session)}:${latest}`,
      kind: 'agreement-unsigned',
      title: `${requests.length} for ${possessiveDay(session, now, tz)} ${cls.name}`,
      detail: `${shortDate(session, tz)} · ${clock(session, tz)}`,
      href: '/agreements',
      actionLabel: 'Send reminder',
      occurredAt: new Date(latest).toISOString(),
      dueAt: session.toISOString(),
      urgent: until <= INBOX_AGREEMENT_URGENT_HOURS * HOUR_MS,
    });
  }
  return items;
}

const NEEDS_ATTENTION_ACTIONS: Record<NeedsAttentionKind, string> = {
  'lesson-unbilled': 'Bill',
  'invoice-overdue': 'Review',
  'invoice-sync-failed': 'Review',
  'hope-unsubmitted': 'Submit',
  'lesson-unattributed': 'Review',
};

/** Kinds that are about a lesson's date, and only chased while it is recent. */
const LESSON_DATED: ReadonlySet<NeedsAttentionKind> = new Set([
  'lesson-unbilled',
  'lesson-unattributed',
]);

/** Kinds that ask someone to be paid for one lesson. Their row id is the lesson's. */
const BILLED_LESSON: ReadonlySet<NeedsAttentionKind> = new Set([
  'lesson-unbilled',
  'hope-unsubmitted',
]);

function needsAttentionItems(sources: InboxSources): InboxItem[] {
  const lookback = ms(sources.now) - INBOX_LESSON_LOOKBACK_DAYS * DAY_MS;
  // One lesson, one row: a lesson to claim or bill that also sits in no block
  // says so on that row instead of being listed twice.
  const rows = sources.needsAttention.flatMap((g) => g.rows);
  const toBill = new Set(rows.filter((r) => BILLED_LESSON.has(r.kind)).map((r) => r.id));
  const noBlock = new Set(
    rows.filter((r) => r.kind === 'lesson-unattributed').map((r) => r.id)
  );
  const items: InboxItem[] = [];
  for (const group of sources.needsAttention) {
    for (const row of group.rows) {
      if (row.kind === 'lesson-unattributed' && toBill.has(row.id)) continue;
      const occurred = row.occurredAt ? new Date(row.occurredAt) : undefined;
      if (LESSON_DATED.has(row.kind) && (!occurred || ms(occurred) < lookback)) {
        continue;
      }
      const at = occurred ?? sources.now;
      const stamp = occurred ? `:${ms(occurred)}` : '';
      items.push({
        key: `${row.kind}:${row.id}${stamp}`,
        kind: row.kind,
        title: row.label,
        detail:
          BILLED_LESSON.has(row.kind) && noBlock.has(row.id)
            ? [row.detail, 'in no block'].filter(Boolean).join(' · ')
            : row.detail,
        href: row.href ?? '/',
        actionLabel: NEEDS_ATTENTION_ACTIONS[row.kind],
        occurredAt: at.toISOString(),
        // Nobody was asked to pay, or the family can pay (or has paid) twice.
        urgent: row.kind === 'invoice-sync-failed',
      });
    }
  }
  return items;
}

function instructorReadinessItems(sources: InboxSources, tz: string): InboxItem[] {
  const { now } = sources;
  const items: InboxItem[] = [];
  for (const entry of sources.instructorsNotReady) {
    const until = ms(entry.nextSessionAt) - ms(now);
    if (until <= 0 || until > INBOX_INSTRUCTOR_READINESS_WINDOW_DAYS * DAY_MS) {
      continue;
    }
    items.push({
      // Keyed on the session it is about: "Mark done" holds until the
      // instructor's next class is a different one.
      key: `instructor-not-ready:${entry.instructor.id}:${ms(entry.nextSessionAt)}`,
      kind: 'instructor-not-ready',
      title: `${entry.instructor.name} for ${possessiveDay(entry.nextSessionAt, now, tz)} ${entry.nextClass.name}`,
      detail: `Missing ${describeMissingReadiness(entry.missing)}`,
      href: instructorEditHref(entry.instructor.id),
      actionLabel: 'Update',
      // It became something to do when the class came inside the window.
      occurredAt: new Date(
        ms(entry.nextSessionAt) - INBOX_INSTRUCTOR_READINESS_WINDOW_DAYS * DAY_MS
      ).toISOString(),
      dueAt: entry.nextSessionAt.toISOString(),
      urgent: until <= INBOX_INSTRUCTOR_READINESS_URGENT_DAYS * DAY_MS,
    });
  }
  return items;
}

/** A class's earliest session, whether or not it has passed. */
function firstSessionAt(cls: Pick<InboxClass, 'sessions'>): Date | undefined {
  let first: Date | undefined;
  for (const s of cls.sessions) {
    const at = new Date(s.dateTime);
    if (!first || ms(at) < ms(first)) first = at;
  }
  return first;
}

/**
 * The classes worth counting seats for: published, with a minimum, and whose
 * FIRST session is still ahead and within the window. A class that has
 * already started is running, minimum or not.
 */
export function classesForMinimumCheck<T extends InboxMinimumClass>(
  classes: ReadonlyArray<T>,
  now: Date
): T[] {
  return classes.filter((cls) => {
    if (cls.status !== 'published') return false;
    if (typeof cls.minimumEnrollment !== 'number' || cls.minimumEnrollment < 1) {
      return false;
    }
    const first = firstSessionAt(cls);
    if (!first) return false;
    const until = ms(first) - ms(now);
    return until > 0 && until <= INBOX_UNDER_MINIMUM_WINDOW_DAYS * DAY_MS;
  });
}

function underMinimumItems(sources: InboxSources, tz: string): InboxItem[] {
  const { now } = sources;
  const items: InboxItem[] = [];
  for (const cls of classesForMinimumCheck(sources.minimumClasses, now)) {
    const minimum = cls.minimumEnrollment as number;
    const confirmed = sources.confirmedSeats.get(cls.id) ?? 0;
    if (confirmed >= minimum) continue;
    const first = firstSessionAt(cls) as Date;
    const until = ms(first) - ms(now);
    items.push({
      // Keyed on the first session, so a rescheduled class comes back.
      key: `class-under-minimum:${cls.id}:${ms(first)}`,
      kind: 'class-under-minimum',
      title: `${possessiveDay(first, now, tz)} ${cls.name}`,
      detail: `${confirmed} of ${minimum} needed · ${shortDate(first, tz)} · ${clock(first, tz)}`,
      href: `/classes/${cls.id}/roster`,
      actionLabel: 'Review',
      // It became something to do when the class came inside the window.
      occurredAt: new Date(
        ms(first) - INBOX_UNDER_MINIMUM_WINDOW_DAYS * DAY_MS
      ).toISOString(),
      dueAt: first.toISOString(),
      urgent: until <= INBOX_UNDER_MINIMUM_URGENT_DAYS * DAY_MS,
    });
  }
  return items;
}

function syncConflictItems(sources: InboxSources): InboxItem[] {
  const pending = sources.syncConflicts;
  if (pending.length === 0) return [];
  const latest = Math.max(...pending.map((c) => ms(c.detectedAt)));
  return [
    {
      key: `sync-conflicts:${pending.length}:${latest}`,
      kind: 'sync-conflicts',
      title: `${pending.length} inventory sync ${pending.length === 1 ? 'conflict' : 'conflicts'}`,
      detail: 'Square or Etsy disagrees with the portal',
      href: '/sync-conflicts',
      actionLabel: 'Review',
      occurredAt: new Date(latest).toISOString(),
      urgent: false,
    },
  ];
}

function staffHoursItems(sources: InboxSources): InboxItem[] {
  const open = sources.openWorkShifts;
  if (open.length === 0) return [];
  const latest = Math.max(...open.map((s) => ms(s.updatedAt)));
  return [
    {
      key: `staff-hours:${open.length}:${latest}`,
      kind: 'staff-hours',
      title: `${open.length} ${open.length === 1 ? 'shift' : 'shifts'} to approve`,
      detail: `${formatWorkMinutes(totalWorkShiftMinutes(open))} not yet in Square`,
      href: '/staff-hours',
      actionLabel: 'Review',
      occurredAt: new Date(latest).toISOString(),
      urgent: false,
    },
  ];
}

/** Always two decimals: "$20.00 of $63.60". */
function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function partialRefundItems(sources: InboxSources): InboxItem[] {
  const lookback = ms(sources.now) - INBOX_REFUND_LOOKBACK_DAYS * DAY_MS;
  const classNames = new Map(sources.classes.map((c) => [c.id, c.name]));
  const items: InboxItem[] = [];
  for (const registration of sources.refundedRegistrations) {
    if (!hasOpenPartialRefund(registration)) continue;
    const at = registration.lastRefundAt ?? registration.updatedAt;
    if (ms(at) < lookback) continue;
    const refunded = registration.refundedAmountCents ?? 0;
    const who = registration.customerName?.trim();
    items.push({
      // The amount is in the key, so a further partial refund comes back.
      key: `refund-partial:${registration.id}:${refunded}`,
      kind: 'refund-partial',
      title: classNames.get(registration.classId) ?? 'Class registration',
      // Amount first: on a narrow card the end of the line is clipped.
      detail: [
        `${dollars(refunded)} of ${dollars(registration.pricePaidCents)} refunded in Square`,
        who,
      ]
        .filter(Boolean)
        .join(' · '),
      href: `/classes/${registration.classId}/roster`,
      actionLabel: 'Review',
      occurredAt: at.toISOString(),
      urgent: false,
    });
  }
  return items;
}

function refundReviewItems(sources: InboxSources): InboxItem[] {
  const lookback = ms(sources.now) - INBOX_REFUND_LOOKBACK_DAYS * DAY_MS;
  const classNames = new Map(sources.classes.map((c) => [c.id, c.name]));
  const items: InboxItem[] = [];
  for (const registration of sources.refundReviews) {
    if (!hasOpenRefundReview(registration) || !registration.refundReviewAt) continue;
    const at = registration.refundReviewAt;
    if (ms(at) < lookback) continue;
    const who = registration.customerName?.trim();
    items.push({
      // Per refund: a second flagged refund on the same registration is new.
      key: `refund-review:${registration.id}:${registration.refundReviewId ?? ms(at)}`,
      kind: 'refund-review',
      title: classNames.get(registration.classId) ?? 'Class registration',
      // Amount and question first: on a narrow card the end is clipped.
      detail: [
        `${dollars(registration.refundReviewAmountCents ?? 0)} refunded in Square on a sale that included this class. Was it the class?`,
        who,
      ]
        .filter(Boolean)
        .join(' · '),
      href: `/classes/${registration.classId}/roster`,
      actionLabel: 'Review',
      occurredAt: at.toISOString(),
      urgent: false,
    });
  }
  return items;
}

/** A note on one line, clipped: the full text is on the roster. */
export function noteExcerpt(note: string): string {
  const line = note.replace(/\s+/g, ' ').trim();
  if (line.length <= INBOX_NOTE_EXCERPT_LENGTH) return line;
  return `${line.slice(0, INBOX_NOTE_EXCERPT_LENGTH - 1).trimEnd()}…`;
}

/** Statuses whose registration no longer needs anyone to read its note. */
const NOTE_CLOSED_STATUSES: ReadonlySet<string> = new Set(['cancelled', 'refunded']);

/**
 * The note worth listing, if any: not blank, on a registration that is paid
 * for (`pending` is still checking out) and not cancelled, and recent.
 */
function listableNote(
  note: string | undefined | null,
  status: string,
  createdAt: Date,
  now: Date
): string | undefined {
  const text = note?.trim();
  if (!text || status === 'pending' || NOTE_CLOSED_STATUSES.has(status)) {
    return undefined;
  }
  if (ms(createdAt) < ms(now) - INBOX_NOTE_LOOKBACK_DAYS * DAY_MS) return undefined;
  return text;
}

function registrationNoteItems(sources: InboxSources): InboxItem[] {
  const classNames = new Map(sources.classes.map((c) => [c.id, c.name]));
  const items: InboxItem[] = [];

  for (const registration of sources.notedRegistrations) {
    const note = listableNote(
      registration.notes,
      registration.status,
      registration.createdAt,
      sources.now
    );
    if (!note) continue;
    const who = registration.customerName?.trim();
    items.push({
      // Per registration, not per wording: a staff edit to the note does not
      // bring it back once it has been read.
      key: `registration-note:${registration.id}`,
      kind: 'registration-note',
      title: classNames.get(registration.classId) ?? 'Class registration',
      // The note first: on a narrow card the end of the line is clipped.
      detail: [`“${noteExcerpt(note)}”`, who].filter(Boolean).join(' · '),
      href: `/classes/${registration.classId}/roster?registration=${registration.id}`,
      actionLabel: 'Read',
      occurredAt: registration.createdAt.toISOString(),
      urgent: false,
    });
  }

  for (const registration of sources.notedMusicTogetherRegistrations) {
    const note = listableNote(
      registration.accommodations,
      registration.status,
      registration.createdAt,
      sources.now
    );
    if (!note) continue;
    const who = [registration.adultFirstName, registration.adultLastName]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(' ');
    const section = sources.sectionNames.get(registration.sectionId);
    items.push({
      key: `registration-note:mt-${registration.id}`,
      kind: 'registration-note',
      title: section ? `Music Together · ${section}` : 'Music Together registration',
      detail: [`“${noteExcerpt(note)}”`, who || undefined].filter(Boolean).join(' · '),
      href: '/music-together',
      actionLabel: 'Read',
      occurredAt: registration.createdAt.toISOString(),
      urgent: false,
    });
  }
  return items;
}

function cancellationRequestItems(
  sources: InboxSources,
  tz: string
): InboxItem[] {
  const classNames = new Map(sources.classes.map((c) => [c.id, c.name]));
  const items: InboxItem[] = [];
  for (const registration of sources.cancellationRequests) {
    if (!hasOpenCancellationRequest(registration)) continue;
    const at = registration.cancellationRequestedAt;
    if (!at) continue;
    const who = registration.customerName?.trim();
    items.push({
      key: `cancellation-request:${registration.id}:${ms(at)}`,
      kind: 'cancellation-request',
      title: classNames.get(registration.classId) ?? 'Class registration',
      // The ask first: on a narrow card the end is clipped.
      detail: [
        registration.freeCancellationUntil
          ? `Asked to cancel before the free cancellation date (${formatFreeCancellationDeadline(registration.freeCancellationUntil, tz)})`
          : 'Asked to cancel before the free cancellation date',
        who,
        registration.confirmationNumber,
      ]
        .filter(Boolean)
        .join(' · '),
      href: `/classes/${registration.classId}/roster`,
      actionLabel: 'Cancel & refund',
      occurredAt: at.toISOString(),
      urgent: false,
    });
  }
  return items;
}

function waitlistFollowUpItems(sources: InboxSources): InboxItem[] {
  return sources.waitlistFollowUps.map((f) => {
    const people = f.people.length;
    const open = f.openClasses.length;
    const signupAt = Date.parse(f.latestSignupAt);
    const classAt = Date.parse(f.latestClassAt);
    return {
      // "Mark done" holds until someone new signs up or a new class is
      // published: neither date moves back when people book or classes fill.
      key: `waitlist-follow-up:${f.categoryId}:${signupAt}:${classAt}`,
      kind: 'waitlist-follow-up' as const,
      title: f.categoryName,
      detail: `${people} from the waitlist to tell about ${open} open ${open === 1 ? 'class' : 'classes'}`,
      href: WAITLIST_FOLLOW_UP_PATH,
      actionLabel: 'Review',
      occurredAt: new Date(Math.max(signupAt, classAt)).toISOString(),
      urgent: false,
    };
  });
}

function calendarItems(sources: InboxSources, tz: string): InboxItem[] {
  const { now, calendarClasses, heldSeats, waitlistCounts } = sources;
  const seats = (c: Class) => `${heldSeats.get(c.id) ?? 0} of ${c.capacity} seats`;
  /** When the class came inside its window: that is when it became a to-do. */
  const opened = (first: Date, daysBefore: number) =>
    new Date(Math.min(ms(first) - daysBefore * DAY_MS, ms(now))).toISOString();
  const row = (
    cls: Class,
    kind: 'class-draft' | 'class-slow' | 'class-wanted',
    rest: Pick<InboxItem, 'detail' | 'href' | 'actionLabel' | 'occurredAt'>
  ): InboxItem => {
    const first = firstSessionOf(cls) as Date;
    return {
      // Keyed on the first session, so a class that is moved comes back.
      key: `${kind}:${cls.id}:${ms(first)}`,
      kind,
      title: cls.name,
      dueAt: first.toISOString(),
      urgent: false,
      ...rest,
    };
  };
  const emailable = new Set(
    sources.waitlistFollowUps.flatMap((f) =>
      f.people.flatMap((p) => p.offers.map((o) => o.classId))
    )
  );

  return [
    ...waitingDrafts(calendarClasses, now, tz).map((c) => {
      const first = firstSessionOf(c) as Date;
      return row(c, 'class-draft', {
        detail: `${shortDate(first, tz)} · publish it or move the date`,
        href: classEditHref(c.id),
        actionLabel: 'Open draft',
        occurredAt: opened(first, WAITING_DRAFT_DAYS.from),
      });
    }),
    ...slowClasses(calendarClasses, heldSeats, now, tz).map((c) => {
      const first = firstSessionOf(c) as Date;
      const email = emailable.has(c.id);
      return row(c, 'class-slow', {
        detail: `${seats(c)} · ${shortDate(first, tz)}${email ? ' · people waited for one like it' : ''}`,
        href: email ? WAITLIST_FOLLOW_UP_PATH : `/classes/${c.id}/roster`,
        actionLabel: email ? 'Email waitlist' : 'View class',
        occurredAt: opened(first, slowWindowOf(c).from),
      });
    }),
    ...classesWantedAgain(calendarClasses, heldSeats, waitlistCounts, now).map((c) =>
      row(c, 'class-wanted', {
        detail: `Full, ${waitlistCounts.get(c.id)} waiting · add another date`,
        href: '/classes',
        actionLabel: 'Add a date',
        occurredAt: now.toISOString(),
      })
    ),
  ];
}

function instructorPayoutItems(sources: InboxSources): InboxItem[] {
  return sources.instructorPayoutsDue.map((due) => ({
    // Another class, or a change to the amount, is a new key and comes back.
    key: `instructor-payout:${due.instructorId}:${ms(due.lastSessionAt)}:${due.owedCents}`,
    kind: 'instructor-payout' as const,
    title: due.instructorName,
    // First, so a narrow card cannot cut the amount off.
    detail: `${dollars(due.owedCents)} · ${due.classNames.join(', ')}`,
    href: CLASS_INSTRUCTOR_PAYOUTS_PATH,
    actionLabel: 'Review',
    occurredAt: due.firstSessionAt.toISOString(),
    urgent: false,
  }));
}

/**
 * Sort rank: failed charges, then agreements for a class within 48 hours,
 * uncleared instructors teaching within a week and classes under their
 * minimum within three days, then stale inquiries, then
 * new inquiries, then everything else.
 */
export function inboxRank(item: Pick<InboxItem, 'kind' | 'urgent'>): number {
  if (item.kind === 'charge-failed') return 0;
  if (item.kind === 'agreement-unsigned' && item.urgent) return 1;
  if (item.kind === 'instructor-not-ready' && item.urgent) return 1;
  if (item.kind === 'class-under-minimum' && item.urgent) return 1;
  if (item.kind === 'lesson-inquiry') return item.urgent ? 2 : 3;
  return 4;
}

/** Most urgent first; within a rank, soonest deadline, then longest waiting. */
export function sortInboxItems(items: ReadonlyArray<InboxItem>): InboxItem[] {
  return [...items].sort((a, b) => {
    const rank = inboxRank(a) - inboxRank(b);
    if (rank !== 0) return rank;
    if (a.dueAt && b.dueAt) return Date.parse(a.dueAt) - Date.parse(b.dueAt);
    if (a.dueAt) return -1;
    if (b.dueAt) return 1;
    const age = Date.parse(a.occurredAt) - Date.parse(b.occurredAt);
    return age !== 0 ? age : a.key.localeCompare(b.key);
  });
}

/** Every item the sources call for, sorted, before dismissals. */
export function buildInboxItems(sources: InboxSources): InboxItem[] {
  const tz = sources.timeZone ?? DEFAULT_LESSON_TIME_ZONE;
  return sortInboxItems([
    ...chargeItems(sources, tz),
    ...agreementItems(sources, tz),
    ...instructorReadinessItems(sources, tz),
    ...underMinimumItems(sources, tz),
    ...inquiryItems(sources, tz),
    ...craftClubItems(sources),
    ...needsAttentionItems(sources),
    ...syncConflictItems(sources),
    ...staffHoursItems(sources),
    ...partialRefundItems(sources),
    ...refundReviewItems(sources),
    ...registrationNoteItems(sources),
    ...cancellationRequestItems(sources, tz),
    ...waitlistFollowUpItems(sources),
    ...instructorPayoutItems(sources),
    ...calendarItems(sources, tz),
  ]);
}

/** What someone did with an inbox item: marked it done, or put it back. Studio-wide. */
export interface InboxDismissal {
  /** The item's `key`. */
  key: string;
  kind: InboxItemKind;
  /** Unset when an item that cleared itself was put back. */
  dismissedAt?: Date;
  dismissedByUid?: string;
  /** Put back after this; whichever of the two is later wins. */
  restoredAt?: Date;
}

/** An item no longer in the inbox though the thing itself is still open. */
export interface InboxDoneItem {
  item: InboxItem;
  reason: 'marked-done' | 'cleared';
  /** ISO: when it was marked done, or cleared itself. */
  at: string;
}

/**
 * Sort every built item into what is still to do and what is done: marked done
 * by someone, or cleared after `INBOX_AUTO_CLEAR_DAYS`. Putting an item back
 * restarts its clock. Done goes back `INBOX_DONE_DAYS`, newest first.
 */
export function sortOutInbox(
  items: ReadonlyArray<InboxItem>,
  dismissals: ReadonlyArray<InboxDismissal>,
  now: Date
): { items: InboxItem[]; done: InboxDoneItem[] } {
  const byKey = new Map(dismissals.map((d) => [d.key, d]));
  const open: InboxItem[] = [];
  const done: InboxDoneItem[] = [];
  for (const item of items) {
    const record = byKey.get(item.key);
    const dismissedAt = record?.dismissedAt ? ms(record.dismissedAt) : undefined;
    const restoredAt = record?.restoredAt ? ms(record.restoredAt) : undefined;
    if (dismissedAt !== undefined && (restoredAt === undefined || restoredAt < dismissedAt)) {
      done.push({ item, reason: 'marked-done', at: new Date(dismissedAt).toISOString() });
      continue;
    }
    const since = Math.max(Date.parse(item.occurredAt), restoredAt ?? 0);
    const clearsAt = since + INBOX_AUTO_CLEAR_DAYS * DAY_MS;
    if (!item.dueAt && !KEPT_UNTIL_SETTLED.has(item.kind) && clearsAt <= ms(now)) {
      done.push({ item, reason: 'cleared', at: new Date(clearsAt).toISOString() });
      continue;
    }
    open.push(item);
  }
  const oldest = ms(now) - INBOX_DONE_DAYS * DAY_MS;
  return {
    items: open,
    done: done
      .filter((d) => Date.parse(d.at) >= oldest)
      .sort((a, b) => b.at.localeCompare(a.at)),
  };
}

/** Longest key accepted, comfortably above any key built here. */
export const INBOX_KEY_MAX_LENGTH = 400;

/** `kind:rest`, no slashes (Firestore paths), no whitespace. */
export function isWellFormedInboxKey(key: unknown): key is string {
  return (
    typeof key === 'string' &&
    key.length > 0 &&
    key.length <= INBOX_KEY_MAX_LENGTH &&
    /^[a-z-]+:[^\s/]+$/.test(key)
  );
}

/** The kind a key names (every key starts with its kind), if it is a known one. */
export function inboxKindOfKey(key: string): InboxItemKind | undefined {
  const kind = key.split(':')[0];
  return kind in INBOX_KIND_LABELS ? (kind as InboxItemKind) : undefined;
}

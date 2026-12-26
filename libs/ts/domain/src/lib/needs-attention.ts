/**
 * Needs Attention (legacy #807).
 *
 * Six states already existed as data and none of them surfaced as a to-do, so
 * finding any of them meant going looking, per student. Each one is money or
 * compliance quietly going wrong:
 *
 *   - a lesson attributed to no block          → scheduling drifts out of the model
 *   - an invoice that never reached Square     → the family was never asked to pay
 *   - an invoice sent and unpaid for weeks     → nobody is chasing it
 *   - a rendered lesson with no invoice        → work done, never billed
 *   - a rendered Hope lesson never claimed     → money left with the state
 *
 * The classifiers here are pure so the rules can be tested without Firestore,
 * and so the "is this wrong?" question has exactly one definition per state
 * rather than one in a query and another in a component.
 */
import type { Invoice } from './invoice';
import type { Lesson } from './lesson';
import type { Student } from './student';
import { isLessonUnattributed } from './lesson-block';
import type { LessonBlock } from './lesson-block';
import { lessonBillingState } from './lesson-billing-state';
import type { LessonScheduledCharge } from './lesson-scheduled-charge';

export type NeedsAttentionKind =
  | 'lesson-unattributed'
  | 'invoice-sync-failed'
  | 'invoice-overdue'
  | 'lesson-unbilled'
  | 'hope-unsubmitted';

/**
 * How a row is resolved.
 *
 * Every row links to the exact record — not a list to search. Anything that can
 * only be described, never acted on, does not belong in this panel at all.
 *
 * There used to be an `inline` kind too, for the one fix the panel could make
 * itself: turning a student's automatic invoicing back on. Invoicing is
 * explicit now, so that row and the machinery behind it are gone. Bring the
 * concept back when a fix genuinely is one click.
 */
export type NeedsAttentionResolution = 'navigate';

export interface NeedsAttentionRow {
  kind: NeedsAttentionKind;
  /** Stable id for the underlying record, used for keys. */
  id: string;
  /** What is wrong, in the words someone would use out loud. */
  label: string;
  /** Supporting detail — a date, an amount, a student name. */
  detail?: string;
  /** Where the row leads when `resolution` is `navigate`. */
  href?: string;
  resolution: NeedsAttentionResolution;
  /** Amount at stake, when the row is about money. Drives ordering. */
  amountCents?: number;
  /** Which teacher's work this concerns, for self-scoping. */
  teacherId?: string;
  /**
   * ISO: the date the row is about — the lesson's date, or when the invoice
   * was sent or last changed. The Home inbox (#235) ages rows by it and keys
   * dismissals on it.
   */
  occurredAt?: string;
}

export interface NeedsAttentionGroup {
  kind: NeedsAttentionKind;
  title: string;
  /** Why this matters, shown when the group is expanded. */
  because: string;
  rows: NeedsAttentionRow[];
}

/**
 * How long a sent invoice may go unpaid before it is someone's problem.
 *
 * Two weeks: long enough that a family who pays monthly is not nagged, short
 * enough that a lost invoice surfaces inside the same billing cycle.
 */
export const INVOICE_OVERDUE_DAYS = 14;

export function isInvoiceOverdue(
  invoice: Pick<Invoice, 'status' | 'issuedAt'>,
  now: Date = new Date()
): boolean {
  if (invoice.status !== 'sent' || !invoice.issuedAt) return false;
  const age = now.getTime() - invoice.issuedAt.getTime();
  return age >= INVOICE_OVERDUE_DAYS * 86_400_000;
}

export function hasInvoiceSyncFailed(
  invoice: Pick<Invoice, 'squareSyncError' | 'status' | 'squareInvoiceId'>
): boolean {
  if (!invoice.squareSyncError) return false;
  // Voided before it ever reached Square: the send error is stale, not a task.
  // Voided after, the error means the family can still pay it, or has (#104).
  return invoice.status !== 'void' || Boolean(invoice.squareInvoiceId);
}

/**
 * A lesson that was taught and that nobody has been asked to pay for.
 *
 * Since invoicing became explicit, this is the row that carries the work:
 * nothing bills on its own any more, so a taught lesson with no invoice and no
 * charge is money the studio has not asked for yet. Hope lessons are excluded —
 * they bill through EMA and have their own row.
 *
 * It answers through `lessonBillingState`, and it has to (#111). It used to take
 * a set of invoiced lesson ids and nothing else, which was wrong twice over:
 *
 *  - **charges were invisible.** Charging the card is Katie's main way of
 *    billing, so every card-paid lesson was listed as "never invoiced" — the
 *    panel disagreed with the lesson's own screen, and a panel that is mostly
 *    wrong stops being read.
 *  - **a voided invoice still counted.** A void invoice is a cancelled ask and
 *    its lessons are owed again, so it must not keep suppressing the row.
 *
 * Both follow from asking the one question in the one place rather than
 * re-deriving half of it here.
 */
export function isLessonUnbilled(
  lesson: Pick<Lesson, 'id' | 'status'>,
  student: Pick<Student, 'isHopeScholarship'>,
  charges: Array<
    Pick<
      LessonScheduledCharge,
      'status' | 'lessonIds' | 'dueAt' | 'resolvedAt' | 'updatedAt'
    >
  >,
  invoices: Array<Pick<Invoice, 'status' | 'lineItems'>>
): boolean {
  if (student.isHopeScholarship) return false;
  // Only lessons someone explicitly marked taught or missed. Since #157 a past
  // lesson nobody removed counts as having happened everywhere else, but an
  // unpaid one is NOT a problem to chase: past payments were settled outside
  // the portal, and Katie decided they should not be called out (charging one
  // stays possible from the student's Activity, without a nudge). Nobody marks
  // lessons any more, so nothing new lands here.
  if (lesson.status !== 'rendered' && lesson.status !== 'no-show') return false;
  return lessonBillingState(lesson.id, charges, invoices).kind === 'unbilled';
}

/**
 * A Hope lesson explicitly marked taught with no claim, or one EMA rejected.
 *
 * Only *marked* lessons, deliberately — see `isLessonUnbilled`. The Hope page
 * queues every lesson that happened (#157); this panel does not chase them.
 */
export function isHopeUnsubmitted(
  lesson: Pick<Lesson, 'status'>,
  submissionStatus: 'submitted' | 'paid' | 'rejected' | undefined
): boolean {
  if (lesson.status !== 'rendered') return false;
  return submissionStatus === undefined || submissionStatus === 'rejected';
}

export { isLessonUnattributed };
export type { LessonBlock };

/**
 * Order groups by how much it costs to ignore them.
 *
 * Money that will never arrive on its own comes before money that is merely
 * late, which comes before configuration that will cause a problem later. A
 * panel sorted by count instead would put the most numerous nuisance on top.
 */
const KIND_PRIORITY: NeedsAttentionKind[] = [
  'invoice-sync-failed',
  'lesson-unbilled',
  'hope-unsubmitted',
  'invoice-overdue',
  'lesson-unattributed',
];

export function sortAttentionGroups(
  groups: NeedsAttentionGroup[]
): NeedsAttentionGroup[] {
  return [...groups]
    .filter((g) => g.rows.length > 0)
    .sort(
      (a, b) => KIND_PRIORITY.indexOf(a.kind) - KIND_PRIORITY.indexOf(b.kind)
    );
}

export function totalAttentionCount(groups: NeedsAttentionGroup[]): number {
  return groups.reduce((sum, g) => sum + g.rows.length, 0);
}

/**
 * The query parameter the attention row uses to name the lesson it means (#128).
 *
 * A constant rather than two string literals: the Cloud Function writes this
 * into the row's href and the student page reads it back, and those are in
 * different libraries built at different times. Two spellings of `chargeLesson`
 * would not fail a build, a typecheck or a test — the link would simply land on
 * the student page with nothing ticked, which looks exactly like "there was
 * nothing to charge".
 */
export const CHARGE_LESSON_PARAM = 'chargeLesson';

/** The student page, pointed at one lesson's charge (#128). */
export function studentChargeHref(studentId: string, lessonId: string): string {
  return `/students/${studentId}?${CHARGE_LESSON_PARAM}=${lessonId}`;
}

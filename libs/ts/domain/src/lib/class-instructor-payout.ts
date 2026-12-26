/**
 * Class-instructor payouts: what M&S owes a contract instructor for the
 * classes they have taught and not yet been paid for.
 *
 * Statements are made on demand (#344): David can pay after each class,
 * weekly or monthly. A statement claims every finished session nobody has
 * claimed yet, optionally only up to a chosen day, so a later statement in
 * the same month picks up only what is left.
 *
 * Policy (David, 2026-09-29):
 * - The instructor earns `payRate` (e.g. 0.8) of what the student paid for
 *   the class — after discounts, before sales tax (`subtotalCents`). M&S
 *   absorbs the card fee.
 * - Revenue is split evenly across a class's sessions, and each session is
 *   payable once it has ended. A class running Oct 28 and Nov 4 earns half
 *   after each session.
 * - A registration earns a share whenever M&S kept the money: `confirmed`,
 *   `no-show`, or `cancelled` after a payment that was not refunded. A
 *   `cancelled` registration with no `squarePaymentId` never paid (a declined
 *   card, an abandoned hosted-checkout hold) and earns nothing.
 * - A registration moved to another class earns nothing here: its payment went
 *   with it, so the new registration earns on the new class. If the original
 *   class was already paid out, the share comes off that instructor's next
 *   statement, the same as a refund.
 * - A refund before the statement is marked paid means void and regenerate
 *   (the statement reads as stale). A refund after it is paid comes off the
 *   next statement as a negative adjustment.
 *
 * Nothing here moves money. David pays instructors outside the app and
 * records it on the statement.
 *
 * Double payment is prevented by the ledger: every payable unit has a
 * deterministic id (`classSessionEntryId`, `classRefundEntryId`), and the
 * generate transaction refuses to write an id that already exists. This
 * module decides which ids a statement would claim; it never writes.
 */
import type { Class } from './class';
import { getSessionEndTime, getSortedSessions, isPrivateHoursClass } from './class';
import type { Instructor } from './instructor';
import type { Registration } from './registration';
import { isMovedAway } from './registration-move';
import { zonedDateKey } from './schedule-format';

/**
 * Unclaimed sessions from earlier months are swept onto a statement, but never
 * from before this month, so the first statement doesn't pay out all of
 * history. It does not stop anyone generating an earlier month on purpose.
 */
export const CLASS_INSTRUCTOR_PAYOUTS_START_MONTH = '2026-09';

// ── Ledger ────────────────────────────────────────────────────────────

export type PayoutLedgerEntryKind = 'class-session' | 'class-refund';

/**
 * One payable unit, claimed by exactly one statement. The document id is
 * deterministic, which is what makes paying it twice impossible.
 */
export interface PayoutLedgerEntry {
  id: string;
  kind: PayoutLedgerEntryKind;
  payeeType: 'instructor';
  payeeId: string;
  statementId: string;
  classId: string;
  registrationId: string;
  /** Index into the class's sessions, sorted earliest-first. `class-session` only. */
  sessionIndex?: number;
  /** When the session started. `class-session` only. */
  sessionAt?: Date;
  /** Class revenue attributed to this unit (0 for refunds). */
  revenueCents: number;
  /** What the instructor is owed for this unit; negative for refunds. */
  shareCents: number;
  createdAt: Date;
}

/** A ledger entry as the builder proposes it, before a statement owns it. */
export type ProposedLedgerEntry = Omit<PayoutLedgerEntry, 'statementId' | 'createdAt'>;

export function classSessionEntryId(registrationId: string, sessionIndex: number): string {
  return `class-session_${registrationId}_${sessionIndex}`;
}

export function classRefundEntryId(registrationId: string): string {
  return `class-refund_${registrationId}`;
}

// ── Statement ─────────────────────────────────────────────────────────

export type ClassInstructorStatementStatus = 'pending' | 'paid' | 'void';

/** How David paid the instructor, outside the app. */
export type ClassInstructorPaymentMethod = 'payroll' | 'bill-pay' | 'other';

export const CLASS_INSTRUCTOR_PAYMENT_METHOD_LABELS: Record<
  ClassInstructorPaymentMethod,
  string
> = {
  payroll: 'Square Payroll',
  'bill-pay': 'Square Bill Pay',
  other: 'Other',
};

/** One class on a statement, summarised across the sessions it covers. */
export interface StatementClassLine {
  classId: string;
  className: string;
  /** How many sessions the class had when the statement was generated. */
  totalSessions: number;
  /** The sessions this statement pays for, earliest first. */
  sessions: { index: number; at: Date }[];
  /** True when any session here was held before the statement's month. */
  includesEarlierMonths: boolean;
  /** Attendees (sum of `quantity`) across the registrations paid here. */
  headcount: number;
  registrationIds: string[];
  grossCents: number;
  shareCents: number;
}

export interface StatementAdjustment {
  /** `moved`: the registration went to another class after this one was paid out. */
  kind: 'refund' | 'moved';
  registrationId: string;
  classId: string;
  className: string;
  refundedAt?: Date;
  /** When it was moved. `moved` only. */
  movedAt?: Date;
  /** Negative: the share already paid for this registration. */
  shareCents: number;
}

export interface ClassInstructorStatementDraft {
  instructorId: string;
  instructorName: string;
  /** The rate applied; undefined when the instructor has no percentage rate. */
  payRate?: number;
  /**
   * `YYYY-MM`. A label, not a key: the month of the latest session covered.
   * An instructor can have several statements in one month.
   */
  month: string;
  classes: StatementClassLine[];
  adjustments: StatementAdjustment[];
  grossCents: number;
  shareCents: number;
  adjustmentsCents: number;
  totalOwedCents: number;
  /** True when the instructor isn't on a percentage rate; shares are 0 and generate refuses. */
  missingRateConfig: boolean;
  /** The ledger entries a statement generated from this draft would claim. */
  entries: ProposedLedgerEntry[];
}

export interface ClassInstructorStatement
  extends Omit<ClassInstructorStatementDraft, 'entries' | 'missingRateConfig' | 'payRate'> {
  id: string;
  payRate: number;
  status: ClassInstructorStatementStatus;
  /** Ledger entry ids this statement owns. */
  entryIds: string[];
  /** `YYYY-MM-DD`, the day David paid it. */
  paidOn?: string;
  paymentMethod?: ClassInstructorPaymentMethod;
  paymentReference?: string;
  /** When the paid summary was emailed to the instructor. Set once, so it is never sent twice. */
  summaryEmailedAt?: Date;
  voidedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

// ── Month helpers ─────────────────────────────────────────────────────

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isPayoutMonth(value: unknown): value is string {
  return typeof value === 'string' && MONTH_PATTERN.test(value);
}

/** `YYYY-MM` for an instant, read in the studio's timezone. */
export function monthKeyInStudioZone(instant: Date): string {
  return zonedDateKey(instant).slice(0, 7);
}

/**
 * Whether a session held in `sessionMonth` belongs on `month`'s statement:
 * that month itself, or an earlier one back to `startMonth` (a straggler).
 */
export function isInStatementWindow(
  sessionMonth: string,
  month: string,
  startMonth: string = CLASS_INSTRUCTOR_PAYOUTS_START_MONTH
): boolean {
  return sessionMonth === month || (sessionMonth >= startMonth && sessionMonth < month);
}

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar day written `YYYY-MM-DD`. */
export function isPayoutDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

// ── Money ─────────────────────────────────────────────────────────────

/**
 * Whether M&S kept this registration's money, and so owes the instructor a share.
 *
 * `cancelled` covers two different things. A paid registration cancelled
 * without a refund kept its money. But checkout also leaves a `cancelled`
 * registration behind when the card is declined or a hold is abandoned, and
 * nothing was collected for those. Every path that takes a payment (card, gift
 * card, hosted checkout, POS) records `squarePaymentId`, so its absence is
 * what marks a cancellation that never paid.
 *
 * A registration moved to another class keeps its `squarePaymentId`, but the
 * new registration carries the same one and earns for it.
 */
export function registrationEarnsInstructorShare(registration: Registration): boolean {
  if (isMovedAway(registration)) return false;
  switch (registration.status) {
    case 'confirmed':
    case 'no-show':
      return true;
    case 'cancelled':
      return Boolean(registration.squarePaymentId) && !registration.refundedAt;
    default:
      return false;
  }
}

/**
 * Split `totalCents` evenly across `sessionCount` sessions. The parts
 * always sum to the total; the remainder goes to the last session.
 */
export function prorateAcrossSessions(totalCents: number, sessionCount: number): number[] {
  if (sessionCount <= 0) return [];
  const base = Math.floor(totalCents / sessionCount);
  const parts = Array.from({ length: sessionCount }, () => base);
  parts[sessionCount - 1] += totalCents - base * sessionCount;
  return parts;
}

/**
 * The instructor's share for session `index` of `sessionCount`.
 *
 * Computed cumulatively so the shares across every session sum to exactly
 * `round(totalCents × rate)`, however the sessions fall across months.
 */
export function sessionShareCents(
  totalCents: number,
  rate: number,
  sessionCount: number,
  index: number
): number {
  const upTo = (k: number) => Math.round((totalCents * rate * k) / sessionCount);
  return upTo(index + 1) - upTo(index);
}

function percentageRate(instructor: Instructor): number | undefined {
  if (instructor.payRateType !== 'percentage') return undefined;
  if (instructor.payRate === undefined || instructor.payRate === null) return undefined;
  return instructor.payRate;
}

// ── Builder ───────────────────────────────────────────────────────────

export interface BuildClassInstructorStatementInput {
  instructor: Instructor;
  /** `YYYY-MM` */
  month: string;
  /** Classes to consider. Classes taught by someone else are ignored. */
  classes: Class[];
  /** Registrations for those classes, keyed by class id. */
  registrationsByClass: Record<string, Registration[]>;
  /** Ledger entries that already exist for those registrations, on any statement. */
  existingEntries: PayoutLedgerEntry[];
  /** Ids of statements that have been marked paid. */
  paidStatementIds: ReadonlySet<string>;
  now: Date;
  /**
   * `YYYY-MM-DD` in studio time. Sessions held after this day are left for a
   * later statement. It can only narrow what is claimed: a session that has
   * not ended by `now` is never included, whatever this says.
   */
  throughDate?: string;
  /** Defaults to `CLASS_INSTRUCTOR_PAYOUTS_START_MONTH`. */
  startMonth?: string;
}

/**
 * Everything the instructor is owed for `month` that no statement has
 * claimed yet:
 * - sessions held in `month` that have ended;
 * - earlier sessions nobody claimed (a registration entered late), back to
 *   `startMonth`;
 * - negative adjustments for registrations refunded after a paid statement.
 */
export function buildClassInstructorStatementDraft(
  input: BuildClassInstructorStatementInput
): ClassInstructorStatementDraft {
  const { instructor, month, now } = input;
  const startMonth = input.startMonth ?? CLASS_INSTRUCTOR_PAYOUTS_START_MONTH;
  const rate = percentageRate(instructor);
  const existingIds = new Set(input.existingEntries.map((e) => e.id));

  const entries: ProposedLedgerEntry[] = [];
  const classes: StatementClassLine[] = [];
  const adjustments: StatementAdjustment[] = [];

  const ownClasses = input.classes
    .filter((c) => c.instructorId === instructor.id)
    .sort((a, b) => a.name.localeCompare(b.name));

  for (const classEntity of ownClasses) {
    const registrations = input.registrationsByClass[classEntity.id] ?? [];

    if (classEntity.status !== 'cancelled') {
      const line = buildClassLine(classEntity, registrations, {
        instructorId: instructor.id,
        month,
        startMonth,
        rate,
        now,
        throughDate: input.throughDate,
        existingIds,
        entries,
      });
      if (line) classes.push(line);
    }

    for (const registration of registrations) {
      const adjustment = refundAdjustment(
        classEntity,
        registration,
        input.existingEntries,
        input.paidStatementIds,
        existingIds
      );
      if (!adjustment) continue;
      adjustments.push(adjustment);
      entries.push({
        id: classRefundEntryId(registration.id),
        kind: 'class-refund',
        payeeType: 'instructor',
        payeeId: instructor.id,
        classId: classEntity.id,
        registrationId: registration.id,
        revenueCents: 0,
        shareCents: adjustment.shareCents,
      });
    }
  }

  const grossCents = sum(classes.map((c) => c.grossCents));
  const shareCents = sum(classes.map((c) => c.shareCents));
  const adjustmentsCents = sum(adjustments.map((a) => a.shareCents));

  return {
    instructorId: instructor.id,
    instructorName: instructor.name,
    payRate: rate,
    month,
    classes,
    adjustments,
    grossCents,
    shareCents,
    adjustmentsCents,
    totalOwedCents: shareCents + adjustmentsCents,
    missingRateConfig: rate === undefined,
    entries,
  };
}

function buildClassLine(
  classEntity: Class,
  registrations: Registration[],
  ctx: {
    instructorId: string;
    month: string;
    startMonth: string;
    rate: number | undefined;
    now: Date;
    throughDate: string | undefined;
    existingIds: Set<string>;
    entries: ProposedLedgerEntry[];
  }
): StatementClassLine | undefined {
  const sessions = getSortedSessions(classEntity);
  const sessionCount = sessions.length;
  if (sessionCount === 0) return undefined;

  const sessionsHere = new Map<number, Date>();
  const registrationIds = new Set<string>();
  let headcount = 0;
  let grossCents = 0;
  let shareCents = 0;

  const privateHours = isPrivateHoursClass(classEntity);

  for (const registration of registrations) {
    if (!registrationEarnsInstructorShare(registration)) continue;
    // A private hour is one session for one group: its whole payment belongs
    // to the hour it booked. A seat registration is spread across sessions.
    const bookedIndex =
      privateHours && registration.slotStart
        ? sessions.findIndex(
            (s) =>
              new Date(s.dateTime).getTime() ===
              new Date(registration.slotStart as Date).getTime()
          )
        : -1;
    if (privateHours && bookedIndex === -1) continue;
    const revenueParts = privateHours
      ? sessions.map((_, i) => (i === bookedIndex ? registration.subtotalCents : 0))
      : prorateAcrossSessions(registration.subtotalCents, sessionCount);
    let counted = false;

    sessions.forEach((session, index) => {
      if (privateHours && index !== bookedIndex) return;
      const at = new Date(session.dateTime);
      const sessionMonth = monthKeyInStudioZone(at);
      if (!isInStatementWindow(sessionMonth, ctx.month, ctx.startMonth)) return;
      if (getSessionEndTime(session, classEntity.durationMinutes) > ctx.now) return;
      if (ctx.throughDate !== undefined && zonedDateKey(at) > ctx.throughDate) return;
      // A private-hours booking has exactly one entry. Its id doesn't use the
      // session index, which shifts if hours are added before it later; a
      // shifted id would read as unpaid and pay the same booking twice.
      const id = classSessionEntryId(registration.id, privateHours ? 0 : index);
      if (ctx.existingIds.has(id)) return;

      const revenueCents = revenueParts[index];
      const share =
        ctx.rate === undefined
          ? 0
          : privateHours
            ? sessionShareCents(registration.subtotalCents, ctx.rate, 1, 0)
            : sessionShareCents(registration.subtotalCents, ctx.rate, sessionCount, index);

      ctx.entries.push({
        id,
        kind: 'class-session',
        payeeType: 'instructor',
        payeeId: ctx.instructorId,
        classId: classEntity.id,
        registrationId: registration.id,
        sessionIndex: index,
        sessionAt: at,
        revenueCents,
        shareCents: share,
      });
      sessionsHere.set(index, at);
      grossCents += revenueCents;
      shareCents += share;
      counted = true;
    });

    if (counted) {
      registrationIds.add(registration.id);
      // A group counts as the people the host said were coming.
      headcount += privateHours
        ? registration.groupSize ?? registration.quantity
        : registration.quantity;
    }
  }

  if (registrationIds.size === 0) return undefined;

  const orderedSessions = [...sessionsHere.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, at]) => ({ index, at }));

  return {
    classId: classEntity.id,
    className: classEntity.name,
    totalSessions: sessionCount,
    sessions: orderedSessions,
    includesEarlierMonths: orderedSessions.some(
      (s) => monthKeyInStudioZone(s.at) < ctx.month
    ),
    headcount,
    registrationIds: [...registrationIds],
    grossCents,
    shareCents,
  };
}

/**
 * A refunded (or moved away) registration whose sessions were paid on a statement that has
 * since been marked paid, and that has no refund adjustment yet. It gives
 * back exactly what was paid for it.
 */
function refundAdjustment(
  classEntity: Class,
  registration: Registration,
  existingEntries: PayoutLedgerEntry[],
  paidStatementIds: ReadonlySet<string>,
  existingIds: Set<string>
): StatementAdjustment | undefined {
  if (registrationEarnsInstructorShare(registration)) return undefined;
  const moved = isMovedAway(registration);
  if (!moved && registration.status !== 'refunded' && !registration.refundedAt) return undefined;
  if (existingIds.has(classRefundEntryId(registration.id))) return undefined;

  const paidShare = sum(
    existingEntries
      .filter(
        (e) =>
          e.kind === 'class-session' &&
          e.registrationId === registration.id &&
          paidStatementIds.has(e.statementId)
      )
      .map((e) => e.shareCents)
  );
  if (paidShare === 0) return undefined;

  return {
    kind: moved ? 'moved' : 'refund',
    registrationId: registration.id,
    classId: classEntity.id,
    className: classEntity.name,
    refundedAt: registration.refundedAt,
    ...(moved && { movedAt: registration.movedAt }),
    shareCents: -paidShare,
  };
}

// ── On demand ─────────────────────────────────────────────────────────

/**
 * Everything the instructor is owed right now that no statement has claimed:
 * every finished session back to the start month (up to `throughDate` when
 * given), plus refund adjustments.
 *
 * The draft's `month` is a label: the month of the latest session it covers,
 * or the current month when it holds only adjustments.
 */
export function buildOnDemandStatementDraft(
  input: Omit<BuildClassInstructorStatementInput, 'month'>
): ClassInstructorStatementDraft {
  const draft = buildClassInstructorStatementDraft({
    ...input,
    month: monthKeyInStudioZone(input.now),
  });
  const sessionMonths = draft.classes.flatMap((line) =>
    line.sessions.map((s) => monthKeyInStudioZone(s.at))
  );
  if (sessionMonths.length === 0) return draft;
  const month = sessionMonths.reduce((latest, m) => (m > latest ? m : latest));
  return {
    ...draft,
    month,
    classes: draft.classes.map((line) => ({
      ...line,
      includesEarlierMonths: line.sessions.some((s) => monthKeyInStudioZone(s.at) < month),
    })),
  };
}

/**
 * The first and last studio day (`YYYY-MM-DD`) of the sessions a statement
 * or draft pays for. Undefined when it holds only adjustments.
 */
export function statementCoverage(
  statement: Pick<ClassInstructorStatementDraft, 'classes'>
): { from: string; to: string } | undefined {
  const days = statement.classes
    .flatMap((line) => line.sessions.map((s) => zonedDateKey(s.at)))
    .sort();
  if (days.length === 0) return undefined;
  return { from: days[0], to: days[days.length - 1] };
}

// ── Stale check ───────────────────────────────────────────────────────

export type StatementStaleReason =
  | { kind: 'registration-no-longer-earns'; classId: string; registrationId: string; status: Registration['status']; moved?: boolean }
  | { kind: 'sessions-changed'; classId: string; was: number; now: number };

/**
 * Why a pending statement no longer matches the data — a registration on it
 * was refunded or moved, or a class's sessions were edited. The fix is to void and
 * regenerate. Paid and void statements are never stale: refunds after
 * payment are handled as the next statement's adjustment.
 */
export function statementStaleReasons(
  statement: Pick<ClassInstructorStatement, 'status' | 'classes'>,
  classes: Class[],
  registrations: Registration[]
): StatementStaleReason[] {
  if (statement.status !== 'pending') return [];
  const classById = new Map(classes.map((c) => [c.id, c]));
  const registrationById = new Map(registrations.map((r) => [r.id, r]));
  const reasons: StatementStaleReason[] = [];

  for (const line of statement.classes) {
    const current = classById.get(line.classId);
    if (current && current.sessions.length !== line.totalSessions) {
      reasons.push({
        kind: 'sessions-changed',
        classId: line.classId,
        was: line.totalSessions,
        now: current.sessions.length,
      });
    }
    for (const registrationId of line.registrationIds) {
      const registration = registrationById.get(registrationId);
      if (registration && !registrationEarnsInstructorShare(registration)) {
        reasons.push({
          kind: 'registration-no-longer-earns',
          classId: line.classId,
          registrationId,
          status: registration.status,
          ...(isMovedAway(registration) && { moved: true }),
        });
      }
    }
  }
  return reasons;
}

// ── Year total ────────────────────────────────────────────────────────

/**
 * What an instructor was paid in a calendar year, by the day David paid it.
 * This is the figure checked against the 1099-NEC threshold.
 */
export function paidTotalForYear(
  statements: ClassInstructorStatement[],
  instructorId: string,
  year: number
): number {
  return sum(
    statements
      .filter(
        (s) =>
          s.instructorId === instructorId &&
          s.status === 'paid' &&
          s.paidOn?.startsWith(`${year}-`)
      )
      .map((s) => s.totalOwedCents)
  );
}

/**
 * What an instructor was paid in every calendar year they were paid in, by
 * the day David paid it. Keyed by year (`"2026"`). Last year's figure is the
 * one needed in January for the 1099-NEC and the workers' comp audit.
 */
export function paidTotalsByYear(
  statements: ClassInstructorStatement[],
  instructorId: string
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const s of statements) {
    if (s.instructorId !== instructorId || s.status !== 'paid' || !s.paidOn) continue;
    const year = s.paidOn.slice(0, 4);
    totals[year] = (totals[year] ?? 0) + s.totalOwedCents;
  }
  return totals;
}

function sum(values: number[]): number {
  return values.reduce((total, v) => total + v, 0);
}

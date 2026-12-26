/**
 * Lesson domain types
 *
 * Represents individual music lessons scheduled for a Student.
 *
 * Recurring series are modeled as N Lesson records sharing a `seriesId` —
 * each instance is independently editable / cancellable without RRULE
 * exception semantics.
 *
 * `teacherId` on a Lesson is whoever actually taught it (primary or
 * substitute), which is what downstream payout tracking (legacy #283) reads.
 *
 * `status` includes 'rendered' for legacy #282 Hope Scholarship handling (Hope
 * invoicing is per-rendered-lesson).
 *
 * 'no-show' is NOT a flavour of 'cancelled' and NOT a flavour of 'rendered'.
 * It is its own fact, because the two programs treat it oppositely (legacy #796):
 *
 *   - Private pay: the slot was held and the teacher was there, so the family
 *     is charged exactly as if the lesson had happened.
 *   - Hope Scholarship: Hope pays only for services *rendered*, and the family
 *     does not owe it privately either. Nobody is charged; the studio absorbs
 *     it, and it must never reach an EMA submission.
 *
 * Recording a no-show as 'rendered' would bill Hope for a service never
 * rendered; recording it as 'cancelled' would lose the fact and drop the
 * teacher's payout credit on the private-pay side. Hence a third status.
 *
 * Since #157 nobody *has* to set 'rendered' or 'no-show': a past lesson that
 * was not removed happened (`lessonHappened`). Both statuses remain valid for
 * lessons recorded under the old workflow.
 */

import { lessonRoom } from './room';
import type { RoomId } from './room';

export type LessonStatus =
  | 'scheduled'
  | 'rendered'
  | 'no-show'
  | 'cancelled';

export const LESSON_STATUSES: LessonStatus[] = [
  'scheduled',
  'rendered',
  'no-show',
  'cancelled',
];

/**
 * Statuses meaning "the teacher turned up and the slot was consumed".
 *
 * This is the private-pay billing trigger and the room-occupancy test — the
 * room was genuinely used either way. It is deliberately NOT the Hope
 * submission test; see `isSubmittableToHope`.
 */
export const LESSON_SLOT_CONSUMED_STATUSES: LessonStatus[] = [
  'rendered',
  'no-show',
];

export function didConsumeSlot(status: LessonStatus): boolean {
  return LESSON_SLOT_CONSUMED_STATUSES.includes(status);
}

/**
 * Did this lesson happen? (#157)
 *
 * **A lesson whose time has come and that nobody removed happened.** Nothing
 * has to be marked. Katie books lessons a few at a time and deletes the ones
 * that do not take place; asking her to also confirm every one that did was
 * a chore she would not do, and every downstream rule — past-unpaid charging,
 * the Hope queue, teacher payouts — silently saw nothing until she did.
 *
 * 'rendered' and 'no-show' are still honoured, so lessons marked under the
 * old workflow keep meaning what they meant. 'cancelled' never happened.
 *
 * "Has come" is the lesson's start, so the lesson Katie has just taught can be
 * charged for before she leaves the room.
 */
export function lessonHappened(
  lesson: Pick<Lesson, 'status' | 'scheduledAt'>,
  now: Date
): boolean {
  switch (lesson.status) {
    case 'cancelled':
      return false;
    case 'scheduled':
      return lesson.scheduledAt.getTime() <= now.getTime();
    case 'rendered':
    case 'no-show':
      return true;
  }
}

/**
 * May this lesson be billed to the Hope Scholarship?
 *
 * Only a lesson that genuinely happened. Hope funds cannot be retained for
 * services not rendered, so a recorded no-show is structurally excluded here
 * rather than filtered out in a UI somewhere — the exclusion has to be
 * impossible to forget. A lesson that did not happen is deleted (or, under the
 * old workflow, cancelled), so it never reaches this test at all.
 */
export function isSubmittableToHope(
  lesson: Pick<Lesson, 'status' | 'scheduledAt'>,
  now: Date
): boolean {
  if (lesson.status === 'no-show') return false;
  return lessonHappened(lesson, now);
}

/** Why the studio, rather than the family, cancelled a lesson (#210). */
export type LessonCancelReason = 'weather';

/**
 * The room a lesson holds on the calendar: none when it is held online.
 * Read this rather than `lessonRoom` wherever occupancy is the question.
 */
export function lessonOccupiedRoom(
  lesson: Pick<Lesson, 'room' | 'virtual'>
): RoomId | null {
  return lesson.virtual ? null : lessonRoom(lesson.room);
}

/**
 * The teacher's lessons a proposed one would overlap, soonest first.
 *
 * A lesson in the same room is left out: the room check refuses that save, so
 * there is nothing to warn about. What is left is what no other check catches,
 * such as an online lesson over one in the room. Back to back is not an overlap.
 */
export function overlappingLessons(
  proposed: {
    teacherId: string;
    /** One start for a single lesson, one per lesson for a series. */
    starts: Date[];
    durationMinutes: number;
    /** The room it would take; null when online. */
    room: RoomId | null;
    /** The lesson being edited, which cannot overlap itself. */
    lessonId?: string;
  },
  lessons: Lesson[]
): Lesson[] {
  const { teacherId, starts, durationMinutes, room, lessonId } = proposed;
  const end = (start: Date, minutes: number) =>
    start.getTime() + minutes * 60_000;
  return lessons
    .filter(
      (lesson) =>
        lesson.teacherId === teacherId &&
        lesson.id !== lessonId &&
        lesson.status !== 'cancelled' &&
        (room === null || lessonOccupiedRoom(lesson) !== room) &&
        starts.some(
          (start) =>
            start.getTime() < end(lesson.scheduledAt, lesson.durationMinutes) &&
            lesson.scheduledAt.getTime() < end(start, durationMinutes)
        )
    )
    .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
}

export interface Lesson {
  id: string;
  studentId: string;
  /** Scheduled start date/time */
  scheduledAt: Date;
  /** Lesson length in minutes (30, 45, 60) */
  durationMinutes: number;
  /** Actual teacher — primary for most lessons, substitute when applicable */
  teacherId: string;
  /**
   * Student's primary teacher at the time this lesson was created.
   * Snapshotted so substitute-attribution in legacy #283 payout tracking doesn't
   * retroactively flip if Katie later reassigns the student's primary
   * teacher. Optional for backwards-compat with lessons created before
   * this field was introduced — `wasTaughtBySubstitute` falls back to
   * the student's current `primaryTeacherId` when unset.
   */
  primaryTeacherAtCreateId?: string;
  /** Groups lessons generated together as a recurring series */
  seriesId?: string;
  /**
   * The weekly LessonBlock this lesson is attributed to (legacy #686). Required for
   * lessons created after blocks shipped — a lesson must fall on the block's
   * weekday and inside its window. Optional/null for grandfathered lessons
   * created before blocks; those surface as "unattributed" for an admin to fix.
   * An online lesson (`virtual`) needs none.
   */
  blockId?: string | null;
  /**
   * The standing arrangement this lesson was materialised from (legacy #797).
   *
   * Absent for one-off lessons and for anything created before schedules
   * existed. Its presence does NOT make the lesson read-only: moving or
   * cancelling a single week is exactly how an exception is expressed, and the
   * materialiser will not recreate what it already made.
   */
  scheduleId?: string | null;
  /**
   * Bookable room the lesson occupies. Drives the room's calendar event
   * (`onLessonWrite`) and thus the /room-schedule. Every write path now
   * stamps it (Spruce when the caller names none), but it stays optional
   * because lessons created before this field existed have none. Read it
   * through `lessonRoom()`, never directly: the calendar trigger and the
   * room-conflict check must agree that "no room" means Spruce (#156).
   */
  room?: RoomId;
  status: LessonStatus;
  notes?: string;
  /**
   * The cancelled lesson this one replaces, when Katie cancelled a lesson and
   * rescheduled it with a credit (#209).
   *
   * Rescheduling moves the cancelled lesson's payment — the charge or invoice
   * line that named it — onto this lesson, so it reads as paid for everywhere
   * without any reader knowing about credits. This field is the record of why,
   * for the Activity tab. Set only by `rescheduleLessonWithCredit`.
   */
  creditForLessonId?: string | null;
  /**
   * Why the studio cancelled this lesson, when it was the studio (#210). Only
   * `weather` today: the Activity tab labels it. A family's cancellation leaves
   * this unset. Set only by `rescheduleLessonWithCredit`.
   */
  cancelledFor?: LessonCancelReason | null;
  /**
   * Held online instead of in the room: booked that way, or moved online for
   * weather (#210). It is billed like any other lesson and its calendar event
   * stays (so it is on the teacher's week), but it claims no room and needs no
   * block, so it can be at any time.
   */
  virtual?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Input for creating a single lesson. No id / timestamps / seriesId —
 * seriesId is only set when generating a recurring series via
 * CreateLessonSeriesInput. `primaryTeacherAtCreateId` is stamped by the
 * cloud function at create time from the student's current primary
 * teacher.
 */
export type CreateLessonInput = Omit<
  Lesson,
  'id' | 'createdAt' | 'updatedAt' | 'seriesId'
>;

export type UpdateLessonInput = Partial<
  Omit<
    Lesson,
    | 'id'
    | 'studentId'
    | 'seriesId'
    | 'creditForLessonId'
    | 'cancelledFor'
    | 'createdAt'
    | 'updatedAt'
  >
> & {
  id: string;
};

/**
 * Input for generating a recurring series. The client computes the final
 * date list (allowing per-date skips in the preview step) and submits it
 * here; the server writes all N lessons atomically with a shared seriesId.
 * `primaryTeacherAtCreateId` is stamped by the server from the student's
 * current primary teacher at create time.
 */
export interface CreateLessonSeriesInput {
  studentId: string;
  teacherId: string;
  durationMinutes: number;
  /** Concrete list of scheduled start times to create, in order. */
  scheduledAts: Date[];
  notes?: string;
  /** Bookable room applied to every lesson in the series. */
  room?: RoomId;
  /** Snapshot stamp applied to every lesson in the series; set server-side. */
  primaryTeacherAtCreateId?: string;
  /** Weekly block every lesson in the series is attributed to (legacy #686). */
  blockId?: string | null;
  /**
   * Status to create the lessons in. Defaults to `scheduled`.
   *
   * Set to `rendered` (or `no-show`) to **backfill lessons that already
   * happened** — the path that gets a Hope student's taught-but-unrecorded
   * lessons into the portal so they can be claimed (legacy #799). Backfilling produces
   * ordinary Lesson records, deliberately: everything downstream (payouts,
   * the Hope queue, the room schedule) reads lessons, and a parallel "historical
   * lesson" shape would have to be taught to all of it.
   */
  status?: LessonStatus;
}

/**
 * Is this series request a backfill of lessons that already happened?
 *
 * Backfills are exempt from block attribution (legacy #686). That rule exists so *new*
 * lessons cannot be dropped at arbitrary times; a lesson that already happened
 * happened, whether or not a block covers that weekday, and refusing to record
 * it would mean refusing to claim money the studio has earned. Such lessons are
 * created with `blockId: null` and surface as "needs a block" for an admin to
 * resolve — the same grandfather path pre-block lessons already use.
 */
export function isBackfillSeries(input: {
  status?: LessonStatus;
  scheduledAts: Date[];
}, now: Date = new Date()): boolean {
  if (!input.status || input.status === 'scheduled') return false;
  if (input.scheduledAts.length === 0) return false;
  return input.scheduledAts.every((d) => d.getTime() <= now.getTime());
}

export function isLessonUpcoming(
  lesson: Lesson,
  now: Date = new Date(),
): boolean {
  return (
    lesson.status === 'scheduled' &&
    lesson.scheduledAt.getTime() > now.getTime()
  );
}

export function isLessonPast(lesson: Lesson, now: Date = new Date()): boolean {
  return lesson.scheduledAt.getTime() <= now.getTime();
}

/**
 * Was this lesson taught by someone other than the student's primary
 * teacher? Uses the snapshot `primaryTeacherAtCreateId` when available,
 * falls back to the student's current `primaryTeacherId` for legacy
 * lessons created before the snapshot field was introduced.
 *
 * Payout attribution in legacy #283 relies on this: substitutes get credit for
 * lessons they actually taught, regardless of which teacher the student
 * is currently assigned to.
 */
export function wasTaughtBySubstitute(
  lesson: Pick<Lesson, 'teacherId' | 'primaryTeacherAtCreateId'>,
  currentPrimaryTeacherId?: string,
): boolean {
  const baseline = lesson.primaryTeacherAtCreateId ?? currentPrimaryTeacherId;
  if (!baseline) {
    // No snapshot and no current primary — cannot conclude substitute.
    return false;
  }
  return lesson.teacherId !== baseline;
}

/**
 * The document id of the lesson that replaces `lessonId` on a reschedule with
 * credit (#209).
 *
 * Deterministic, so one cancelled lesson can carry at most one credit and a
 * retried request finds the replacement it already made instead of booking a
 * second one.
 */
export function creditLessonId(lessonId: string): string {
  return `${lessonId}-credit`;
}

/**
 * `lessonIds` with `from` replaced by `to`, or null when `from` is not there.
 *
 * How a reschedule with credit moves a payment from the cancelled lesson to
 * its replacement (#209): the charge keeps its amount and its idempotency key,
 * and simply names the teaching it now pays for.
 */
export function replaceCoveredLesson(
  lessonIds: readonly string[],
  from: string,
  to: string
): string[] | null {
  if (!lessonIds.includes(from)) return null;
  return lessonIds.map((id) => (id === from ? to : id));
}

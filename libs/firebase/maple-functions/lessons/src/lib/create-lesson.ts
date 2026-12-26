/**
 * Create Lesson Cloud Function
 *
 * Admin + lesson-teacher (scoped-roles epic #49). A lesson teacher may only
 * create lessons they teach (the new lesson's teacherId must be their own
 * instructor id); admins may create for anyone. Used for first-lesson
 * bookings; recurring series use createLessonSeries.
 */
import {
  assertCanManageLesson,
  assertRoomCanBeBooked,
  assertRoomIsFree,
  type FunctionContext,
  resolveLessonBlock,
} from '@maple/firebase/functions';
import { LessonRepository, StudentRepository } from '@maple/firebase/database';
import { lessonRoom } from '@maple/ts/domain';
import { lessonValidation } from '@maple/ts/validation';
import type {
  CreateLessonRequest,
  CreateLessonResponse,
} from '@maple/ts/firebase/api-types';

export async function createLesson(
  data: CreateLessonRequest,
  context: FunctionContext,
): Promise<CreateLessonResponse> {
  // A lesson teacher may only create a lesson assigned to themselves.
  await assertCanManageLesson(context, data.teacherId);

  // A lesson that names no room is taught in Spruce, and the calendar
  // already treats it that way — so stamp it, and check it, as Spruce.
  // Dates arrive as ISO strings over the wire; coerce before validation.
  // `creditForLessonId` is only ever set by rescheduleLessonWithCredit (#209):
  // it says a payment was moved onto this lesson, which a plain create never does.
  const coerced = {
    ...data,
    creditForLessonId: null,
    cancelledFor: null,
    room: lessonRoom(data.room),
    virtual: data.virtual === true,
    scheduledAt:
      data.scheduledAt instanceof Date
        ? data.scheduledAt
        : new Date(data.scheduledAt as unknown as string),
  };

  const validationResult = lessonValidation(coerced);
  if (!validationResult.isValid()) {
    const errors = validationResult.getErrors();
    const errorMessages = Object.entries(errors)
      .map(([field, msgs]) => `${field}: ${msgs.join(', ')}`)
      .join('; ');
    throw new Error(`Validation failed: ${errorMessages}`);
  }

  // Block attribution (legacy #686), with the legacy #835 escape hatches: the caller may
  // pass a `blockStrategy` asking for a block to be derived from this lesson
  // or for a nearby one to be widened, instead of dead-ending when none fits.
  // `recurring: false` — a single lesson is not standing availability, so any
  // block derived here covers only its own date.
  // An online lesson uses no room, so it needs no block either.
  const blockId = coerced.virtual
    ? null
    : await resolveLessonBlock({
        strategy: data.blockStrategy,
        blockId: coerced.blockId,
        teacherId: coerced.teacherId,
        scheduledAts: [coerced.scheduledAt],
        durationMinutes: coerced.durationMinutes,
        recurring: false,
        context,
      });

  // Two things cannot be in the room at once (legacy #841). Checked against
  // calendar events, so a rental or a Music Together class blocks the slot
  // just as another lesson would.
  if (!coerced.virtual) {
    await assertRoomCanBeBooked(coerced.room);
    await assertRoomIsFree([
      {
        room: coerced.room,
        scheduledAt: coerced.scheduledAt,
        durationMinutes: coerced.durationMinutes,
      },
    ]);
  }

  const student = await StudentRepository.findById(coerced.studentId);
  if (!student) {
    throw new Error(`Student not found: ${coerced.studentId}`);
  }

  // Snapshot the student's current primary teacher so later reassignment
  // of the student can't retroactively flip substitute attribution for
  // this lesson. See legacy #283 payout tracking.
  const lesson = await LessonRepository.create({
    ...coerced,
    blockId,
    primaryTeacherAtCreateId:
      coerced.primaryTeacherAtCreateId ?? student.primaryTeacherId,
  });

  return { lesson };
}

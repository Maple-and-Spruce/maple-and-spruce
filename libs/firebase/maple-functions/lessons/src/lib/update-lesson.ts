/**
 * Update Lesson Cloud Function
 *
 * Admin + lesson-teacher (scoped-roles epic #49). A lesson teacher may only
 * update lessons they teach (ownership check on the lesson's teacherId);
 * admins may update any. Used for reschedule (scheduledAt), duration change,
 * substitute teacher, status transitions (scheduled ↔ cancelled; rendered is
 * set by legacy #282), and notes.
 */
import {
  assertCanManageLesson,
  assertRoomCanBeBooked,
  assertRoomIsFree,
  type FunctionContext,
  resolveLessonBlock,
  throwNotFound,
} from '@maple/firebase/functions';
import {
  LessonBlockRepository,
  LessonRepository,
  LessonScheduledChargeRepository,
} from '@maple/firebase/database';
import { lessonValidation } from '@maple/ts/validation';
import {
  lessonOccupiedRoom,
  lessonRoom,
  planBlockAttribution,
  releaseLessonFromCharge,
} from '@maple/ts/domain';
import type {
  UpdateLessonRequest,
  UpdateLessonResponse,
} from '@maple/ts/firebase/api-types';

/**
 * Take a just-cancelled lesson out of any charge that has not been taken yet.
 *
 * Failures here are logged and swallowed: the lesson *is* cancelled, and
 * throwing would tell the teacher their cancellation failed when it did not.
 * The charge screen still shows the block, so an admin can waive or cancel it.
 */
async function releaseLessonFromScheduledCharges(
  studentId: string,
  lessonId: string,
): Promise<void> {
  try {
    const charges = await LessonScheduledChargeRepository.findAll({
      studentId,
      status: 'scheduled',
    });
    for (const charge of charges) {
      if (!charge.lessonIds.includes(lessonId)) continue;
      const outcome = releaseLessonFromCharge(charge, lessonId);
      if (outcome.action === 'cancel') {
        await LessonScheduledChargeRepository.tryCancel(charge.id);
      } else {
        await LessonScheduledChargeRepository.tryReleaseLesson(
          charge.id,
          lessonId,
          outcome.amountCents,
        );
      }
    }
  } catch (error) {
    console.error(
      `[update-lesson] could not release cancelled lesson ${lessonId} from its charge:`,
      error instanceof Error ? error.message : error,
    );
  }
}

export async function updateLesson(
  data: UpdateLessonRequest,
  context: FunctionContext,
): Promise<UpdateLessonResponse> {
  const existing = await LessonRepository.findById(data.id);
  if (!existing) {
    throwNotFound('Lesson', data.id);
  }

  // Ownership: a lesson teacher may only touch a lesson they currently teach.
  await assertCanManageLesson(context, existing.teacherId);

  // Coerce scheduledAt if caller sent a string, but only include it in
  // the update payload when it was actually provided — spreading
  // `scheduledAt: undefined` into `merged` below would wipe the
  // existing value during the merge-for-validation step.
  // `creditForLessonId` (#209) and `cancelledFor` (#210) are not editable;
  // see rescheduleLessonWithCredit.
  const coercedUpdates: UpdateLessonRequest = { ...data };
  const readOnly = coercedUpdates as {
    creditForLessonId?: unknown;
    cancelledFor?: unknown;
  };
  delete readOnly.creditForLessonId;
  delete readOnly.cancelledFor;
  if (data.scheduledAt !== undefined) {
    coercedUpdates.scheduledAt =
      data.scheduledAt instanceof Date
        ? data.scheduledAt
        : new Date(data.scheduledAt as unknown as string);
  }

  // Merge with existing so partial updates still pass full validation
  const merged = { ...existing, ...coercedUpdates };
  const validationResult = lessonValidation(merged);
  if (!validationResult.isValid()) {
    const errors = validationResult.getErrors();
    const errorMessages = Object.entries(errors)
      .map(([field, msgs]) => `${field}: ${msgs.join(', ')}`)
      .join('; ');
    throw new Error(`Validation failed: ${errorMessages}`);
  }

  // Block enforcement (legacy #686): only when this update reschedules (time/duration)
  // or (re)attributes a block, AND a block is in effect. Grandfathered lessons
  // with no block stay editable for status/notes without being forced into one.
  const reschedules =
    coercedUpdates.scheduledAt !== undefined ||
    data.durationMinutes !== undefined;
  const reattributes = data.blockId !== undefined;
  // A `blockStrategy` is itself a reattribution — Katie moving a lesson to a
  // time no block covers and asking for one to be derived or widened (legacy #835).
  // An online lesson needs no block, whatever time it moves to.
  if (
    !merged.virtual &&
    (reschedules || reattributes || data.blockStrategy) &&
    (merged.blockId || data.blockStrategy)
  ) {
    const resolvedBlockId = await resolveLessonBlock({
      strategy: data.blockStrategy,
      blockId: merged.blockId,
      teacherId: merged.teacherId,
      scheduledAts: [merged.scheduledAt],
      durationMinutes: merged.durationMinutes,
      recurring: false,
      context,
    });
    coercedUpdates.blockId = resolvedBlockId;
  } else if (existing.virtual && !merged.virtual) {
    // Back in person with no block named. While online it may have been booked
    // without one, or moved off it, so look for one that covers the time now.
    // With none, it shows as needing a block, like any lesson without one.
    const blocks = await LessonBlockRepository.findAll({
      teacherId: merged.teacherId,
    });
    coercedUpdates.blockId =
      planBlockAttribution(blocks, {
        teacherId: merged.teacherId,
        scheduledAt: merged.scheduledAt,
        durationMinutes: merged.durationMinutes,
        recurring: false,
      }).fits?.id ?? null;
  }

  // Only when the booking actually moves. A status or notes edit must not
  // be refused because the lesson occupies its own slot (legacy #841), and the
  // lesson's own calendar event is excluded for the same reason.
  const movesInRoom =
    coercedUpdates.scheduledAt !== undefined ||
    data.durationMinutes !== undefined ||
    data.room !== undefined ||
    // Coming back in person from online (#210) takes the room again.
    (data.virtual === false && existing.virtual === true);
  // A lesson held online holds no room, so it cannot clash with anything.
  const occupiedRoom = lessonOccupiedRoom(merged);

  await assertRoomCanBeBooked(data.room, lessonRoom(existing.room));
  if (movesInRoom && occupiedRoom && merged.status !== 'cancelled') {
    await assertRoomIsFree([
      {
        // A lesson saved before rooms existed is on the calendar as Spruce.
        room: occupiedRoom,
        scheduledAt: merged.scheduledAt,
        durationMinutes: merged.durationMinutes,
        excludeSourceRef: `lessons/${data.id}`,
      },
    ]);
  }

  const lesson = await LessonRepository.update(coercedUpdates);

  // A cancelled lesson must not stay inside a charge nobody has paid yet:
  // the family would be billed for teaching everyone agreed would not
  // happen (#105). Only `scheduled` charges are touched — once the money has
  // moved, studio policy is that prepaid means committed.
  if (
    coercedUpdates.status === 'cancelled' &&
    existing.status !== 'cancelled'
  ) {
    await releaseLessonFromScheduledCharges(existing.studentId, data.id);
  }

  return { lesson };
}

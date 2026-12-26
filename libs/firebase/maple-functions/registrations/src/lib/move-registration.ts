/**
 * Move Registration
 *
 * Moves a registration to another class: a make-up after a missed class, or a
 * wrong date. In one transaction the original is cancelled without a refund,
 * a confirmed registration on the other class takes over its payment, both get
 * a staff note and a history entry, and the customer's email is queued.
 *
 * No money moves, so this needs no Square. A price difference is settled
 * outside the portal.
 *
 * Asking twice for the same move (a double click, a retry) returns the first
 * one's result.
 */
import {
  type FunctionContext,
  isE2ETestEmail,
  throwFailedPrecondition,
  throwInvalidArgument,
  throwNotFound,
} from '@maple/firebase/functions';
import {
  ClassRepository,
  RegistrationActivityRepository,
  RegistrationRepository,
  getDb,
} from '@maple/firebase/database';
import {
  MOVE_NOTE_MAX_LENGTH,
  appendStaffNote,
  describeClassForMove,
  isMovedAway,
  moveSeatsProblem,
  moveSourceProblem,
  moveStaffNotes,
  moveTargetProblem,
  openSeats,
  type CreateRegistrationActivityInput,
} from '@maple/ts/domain';
import type {
  MoveRegistrationRequest,
  MoveRegistrationResponse,
} from '@maple/ts/firebase/api-types';
import { buildRegistrationMovedEmail } from './registration-moved-email';

/**
 * Fields about the original class rather than the purchase. Everything else is
 * copied, including the attribution fields that are not on the domain type.
 * The "already sent" markers must go, or the new class's emails would be
 * skipped; `createdAt` stays, because that is when the sale was made and
 * reports count sales by it.
 */
const NOT_COPIED: readonly string[] = [
  'confirmationSentAt',
  'reminderSentAt',
  'reminderSentForSessions',
  'followUpSentAt',
  'textReminderSentAt',
  'textReviewSentAt',
  'cancellationRequestedAt',
];

function assertValid(data: MoveRegistrationRequest): void {
  if (!data.id) throwInvalidArgument('Registration ID is required');
  if (!data.targetClassId) throwInvalidArgument('Choose a class to move to');
  if (typeof data.emailCustomer !== 'boolean') {
    throwInvalidArgument('emailCustomer must be true or false');
  }
  if (data.note !== undefined && data.note !== null) {
    if (typeof data.note !== 'string') {
      throwInvalidArgument('note must be text');
    }
    if (data.note.length > MOVE_NOTE_MAX_LENGTH) {
      throwInvalidArgument(
        `Keep the note to ${MOVE_NOTE_MAX_LENGTH} characters`
      );
    }
  }
}

export async function moveRegistration(
  data: MoveRegistrationRequest,
  context: FunctionContext
): Promise<MoveRegistrationResponse> {
  assertValid(data);

  const found = await RegistrationRepository.findById(data.id);
  if (!found) throwNotFound('Registration', data.id);
  // Read outside the transaction, like checkout does: what matters under
  // contention is the registration and the seats.
  const [fromClass, toClass] = await Promise.all([
    ClassRepository.findById(found.classId),
    ClassRepository.findById(data.targetClassId),
  ]);
  if (!toClass) throwNotFound('Class', data.targetClassId);

  const db = getDb();
  const originalRef = RegistrationRepository.getDocRef(data.id);
  const newRef = RegistrationRepository.getDocRef();

  const result = await db.runTransaction(async (tx) => {
    // === Reads ===
    const originalSnap = await tx.get(originalRef);
    const original = RegistrationRepository.fromSnapshot(originalSnap);
    if (!original) throwNotFound('Registration', data.id);

    if (
      isMovedAway(original) &&
      original.movedToClassId === data.targetClassId
    ) {
      return { newId: original.movedToRegistrationId as string, emailed: false };
    }
    const now = new Date();
    // A customer cancelling online may be getting their money back right now.
    if (await RegistrationRepository.isCancellationHeld(tx, data.id, now)) {
      throwFailedPrecondition(
        'Someone is cancelling this registration right now. Wait a minute, then open it again.'
      );
    }
    const seated = await tx.get(
      RegistrationRepository.getCollectionRef()
        .where('classId', '==', data.targetClassId)
        .where('status', 'in', ['pending', 'confirmed'])
    );

    // === Checks ===
    const taken = seated.docs.reduce(
      (sum, doc) => sum + (Number(doc.data()['quantity']) || 1),
      0
    );
    const problem =
      moveSourceProblem(original) ??
      moveTargetProblem(toClass, original, now) ??
      moveSeatsProblem(openSeats(toClass, taken), original.quantity);
    if (problem) throwFailedPrecondition(problem);

    // === Writes ===
    const notes = moveStaffNotes({
      from: fromClass,
      to: toClass,
      fromRegistrationId: originalRef.id,
      toRegistrationId: newRef.id,
      at: now,
      by: context.email,
      note: data.note,
    });
    const actor = {
      at: now,
      ...(context.uid && { actorUid: context.uid }),
      ...(context.email && { actorEmail: context.email }),
    };

    tx.update(originalRef, {
      status: 'cancelled',
      movedToRegistrationId: newRef.id,
      movedToClassId: toClass.id,
      movedAt: now,
      staffNotes: appendStaffNote(original.staffNotes, notes.onOriginal),
      updatedAt: now,
    });
    const movedTo: CreateRegistrationActivityInput = {
      ...actor,
      type: 'moved-to',
      fromStatus: original.status,
      toStatus: 'cancelled',
      otherRegistrationId: newRef.id,
      otherClassId: toClass.id,
      otherClassLabel: describeClassForMove(toClass),
    };
    tx.set(RegistrationActivityRepository.newEntryRef(originalRef.id), movedTo);

    const copied = Object.fromEntries(
      Object.entries(originalSnap.data() ?? {}).filter(
        ([field]) => !NOT_COPIED.includes(field)
      )
    );
    tx.set(newRef, {
      ...copied,
      classId: toClass.id,
      status: 'confirmed',
      movedFromRegistrationId: originalRef.id,
      movedFromClassId: original.classId,
      staffNotes: appendStaffNote(original.staffNotes, notes.onNew),
      updatedAt: now,
    });
    const movedFrom: CreateRegistrationActivityInput = {
      ...actor,
      type: 'moved-from',
      toStatus: 'confirmed',
      otherRegistrationId: originalRef.id,
      otherClassId: original.classId,
      otherClassLabel: describeClassForMove(fromClass),
    };
    tx.set(RegistrationActivityRepository.newEntryRef(newRef.id), movedFrom);

    const to = original.customerEmail?.trim();
    const emailed = data.emailCustomer && !!to && !isE2ETestEmail(to);
    if (emailed) {
      tx.set(db.collection('mail').doc(`registration-moved-${newRef.id}`), {
        to,
        message: buildRegistrationMovedEmail({
          customerName: original.customerName,
          quantity: original.quantity,
          confirmationNumber: original.confirmationNumber,
          fromClassName: fromClass?.name,
          toClass,
        }),
      });
    }
    return { newId: newRef.id, emailed };
  });

  const [original, registration] = await Promise.all([
    RegistrationRepository.findById(data.id),
    RegistrationRepository.findById(result.newId),
  ]);
  if (!original) throwNotFound('Registration', data.id);
  if (!registration) throwNotFound('Registration', result.newId);
  return { original, registration, emailed: result.emailed };
}

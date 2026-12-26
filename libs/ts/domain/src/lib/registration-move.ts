/**
 * Moving a registration to another class: a make-up after a missed class, or
 * a customer who picked the wrong date.
 *
 * The original is cancelled without a refund and a new registration on the
 * other class takes over the payment. Both are linked, so anything that adds
 * up money or pays an instructor can tell the original no longer owns the
 * payment (`isMovedAway`). Any price difference is settled outside the portal.
 */
import {
  getSortedSessions,
  isPrivateHoursClass,
  type Class,
} from './class';
import type { Registration } from './registration';

/** Longest note staff can add while moving. */
export const MOVE_NOTE_MAX_LENGTH = 500;

/** Whether another registration has taken over this one's seat and payment. */
export function isMovedAway(
  registration: Pick<Registration, 'movedToRegistrationId'>
): boolean {
  return Boolean(registration.movedToRegistrationId);
}

/** Why this registration cannot be moved, or undefined when it can. */
export function moveSourceProblem(
  registration: Pick<
    Registration,
    'status' | 'slotStart' | 'movedToRegistrationId'
  >
): string | undefined {
  if (isMovedAway(registration)) {
    return 'This registration was already moved to another class';
  }
  if (registration.slotStart) {
    return 'A private group hour cannot be moved here';
  }
  switch (registration.status) {
    case 'confirmed':
    case 'no-show':
      return undefined;
    case 'pending':
      return 'This registration has not been paid yet';
    default:
      return `This registration is already ${registration.status}`;
  }
}

/** Seats nobody holds. `seatsTaken` counts pending and confirmed. */
export function openSeats(
  classEntity: Pick<Class, 'capacity'>,
  seatsTaken: number
): number {
  return Math.max(0, classEntity.capacity - seatsTaken);
}

/**
 * Why a class cannot take this registration, ignoring seats, or undefined
 * when it can. Staff can still add to a class whose online sign-up closed
 * early, so only the start of the class counts.
 */
export function moveTargetProblem(
  target: Pick<Class, 'id' | 'status' | 'format' | 'sessions'>,
  registration: Pick<Registration, 'classId'>,
  now: Date
): string | undefined {
  if (target.id === registration.classId) {
    return 'This registration is already on that class';
  }
  if (target.status !== 'published') return 'That class is not published';
  if (isPrivateHoursClass(target)) {
    return 'That class is booked by the hour, so a registration cannot be moved to it';
  }
  const start = firstStart(target);
  if (!start) return 'That class has no dates yet';
  if (start <= now) return 'That class has already started';
  return undefined;
}

/** Why the class has too few seats, or undefined when they fit. */
export function moveSeatsProblem(
  seatsOpen: number,
  quantity: number
): string | undefined {
  if (seatsOpen >= quantity) return undefined;
  if (seatsOpen <= 0) return 'That class is full';
  return `That class has ${seatsOpen} open spot${seatsOpen === 1 ? '' : 's'}, and this registration needs ${quantity}`;
}

/**
 * What the other class costs for the same spots, less what was paid for the
 * class (after any discount), both before tax. Positive: the new class costs
 * more. For information only.
 */
export function movePriceDifferenceCents(
  registration: Pick<Registration, 'subtotalCents' | 'quantity'>,
  targetPriceCents: number
): number {
  return targetPriceCents * registration.quantity - registration.subtotalCents;
}

function firstStart(
  classEntity: Pick<Class, 'sessions'>
): Date | undefined {
  const first = getSortedSessions(classEntity as Class)[0];
  return first ? new Date(first.dateTime) : undefined;
}

/** "Sat, Jan 9, 2027, 10:00 AM" in the studio's time zone. */
export function formatMoveDate(at: Date | string): string {
  return new Date(at).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "Wheel Pottery (Sat, Jan 9, 2027, 10:00 AM)" */
export function describeClassForMove(
  classEntity: Pick<Class, 'name' | 'sessions'> | undefined
): string {
  if (!classEntity) return 'a class no longer in the portal';
  const start = firstStart(classEntity);
  return start
    ? `${classEntity.name} (${formatMoveDate(start)})`
    : classEntity.name;
}

/** The staff note lines written on each side of a move. */
export function moveStaffNotes(input: {
  from: Pick<Class, 'name' | 'sessions'> | undefined;
  to: Pick<Class, 'name' | 'sessions'>;
  fromRegistrationId: string;
  toRegistrationId: string;
  at: Date;
  by?: string;
  note?: string;
}): { onOriginal: string; onNew: string } {
  const day = input.at.toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const when = `on ${day}${input.by ? ` by ${input.by}` : ''}`;
  const note = input.note?.trim() ? ` ${input.note.trim()}` : '';
  return {
    onOriginal: `Moved to ${describeClassForMove(input.to)} ${when}. No refund. New registration: ${input.toRegistrationId}.${note}`,
    onNew: `Moved from ${describeClassForMove(input.from)} ${when}. The payment moved with it. Original registration: ${input.fromRegistrationId}.${note}`,
  };
}

/** `existing` with `line` added as a new paragraph. */
export function appendStaffNote(
  existing: string | null | undefined,
  line: string
): string {
  const current = (existing ?? '').trim();
  return current ? `${current}\n\n${line.trim()}` : line.trim();
}

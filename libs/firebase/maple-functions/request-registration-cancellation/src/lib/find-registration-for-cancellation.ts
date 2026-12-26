/**
 * Shared by the cancel page's calls: `publicSite/lookupRegistrationForCancellation`
 * (what to show), `registrationPayments/cancelOwnRegistration` (cancel and
 * refund) and `requestRegistrationCancellation` (the older ask).
 *
 * A registration is found only by its confirmation number AND the email it
 * was booked with. Confirmation numbers are six characters, so the email is
 * what stops a stranger guessing a booking. Anything else (wrong email, no
 * such number, a checkout never finished) is the same "not found", so the
 * answer reveals nothing.
 */
import {
  ClassRepository,
  RegistrationRepository,
} from '@maple/firebase/database';
import {
  cancellationAnchor,
  freeCancellationUntil,
  hasOpenCancellationRequest,
  isMovedAway,
  isPrivateHoursClass,
  normalizeConfirmationNumber,
  onlineCancellationBlocker,
  type CancellationHandOffReason,
  type Class,
  type Registration,
} from '@maple/ts/domain';
import type { LookupRegistrationForCancellationResponse } from '@maple/ts/firebase/api-types';

export interface RegistrationForCancellation {
  registration: Registration & { status: ShownStatus };
  classEntity: Class | undefined;
  /** When the two weeks count back from (first session or booked hour). */
  startsAt: Date | undefined;
  /** The deadline, only while it is confirmed and the date is still ahead. */
  freeCancellationUntil: Date | undefined;
}

type ShownStatus = Extract<
  LookupRegistrationForCancellationResponse,
  { found: true }
>['status'];

function isShown(
  registration: Registration
): registration is Registration & { status: ShownStatus } {
  return ['confirmed', 'cancelled', 'refunded'].includes(registration.status);
}

function sameEmail(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export async function findRegistrationForCancellation(
  confirmationNumber: string,
  email: string,
  now: Date
): Promise<RegistrationForCancellation | undefined> {
  const number = normalizeConfirmationNumber(confirmationNumber ?? '');
  if (!number || !email?.trim()) return undefined;

  const candidates = await RegistrationRepository.findByConfirmationNumber(number);
  // A registration moved to another class leaves a cancelled original with the
  // same number and email. It is never the one meant. (Moves from before the
  // two were linked are told apart by status, so the active one comes first.)
  const registration = candidates
    .filter((r) => !isMovedAway(r))
    .filter(isShown)
    .filter((r) => sameEmail(r.customerEmail, email))
    .sort(
      (a, b) =>
        Number(b.status === 'confirmed') - Number(a.status === 'confirmed') ||
        b.createdAt.getTime() - a.createdAt.getTime()
    )[0];
  if (!registration) return undefined;

  const classEntity = await ClassRepository.findById(registration.classId);
  const sessions = classEntity?.sessions ?? [];
  return {
    registration,
    classEntity,
    startsAt: cancellationAnchor(sessions, registration.slotStart),
    freeCancellationUntil:
      registration.status === 'confirmed'
        ? freeCancellationUntil(
            { sessions, slotStart: registration.slotStart },
            now
          )
        : undefined,
  };
}

/**
 * Why this cancellation has to go to Katie, or undefined when it can be
 * cancelled and refunded online. See `onlineCancellationBlocker`.
 */
export async function findCancellationBlocker(
  registration: Registration,
  classEntity: Class | undefined
): Promise<CancellationHandOffReason | undefined> {
  const onPayment = registration.squarePaymentId
    ? await RegistrationRepository.findAllBySquarePaymentId(
        registration.squarePaymentId
      )
    : [];
  return onlineCancellationBlocker(registration, {
    privateHours: classEntity !== undefined && isPrivateHoursClass(classEntity),
    sharesPayment: onPayment.some((r) => r.id !== registration.id),
  });
}

/**
 * The cancel page's lookup. Public, read-only. Takes only the request, so it
 * can be a router route as is (a route is also handed the call context).
 */
export function lookupRegistrationForCancellation(data: {
  confirmationNumber: string;
  email: string;
}): Promise<LookupRegistrationForCancellationResponse> {
  return lookupRegistrationForCancellationAt(data, new Date());
}

/** The lookup as of `now`. */
export async function lookupRegistrationForCancellationAt(
  data: { confirmationNumber: string; email: string },
  now: Date
): Promise<LookupRegistrationForCancellationResponse> {
  const found = await findRegistrationForCancellation(
    data?.confirmationNumber,
    data?.email,
    now
  );
  if (!found) return { found: false };
  const { registration, classEntity } = found;
  const requested = hasOpenCancellationRequest(registration);
  return {
    found: true,
    className: classEntity?.name ?? 'your class',
    startsAt: found.startsAt?.toISOString(),
    freeCancellationUntil: found.freeCancellationUntil?.toISOString(),
    cancellationRequested: requested,
    status: registration.status,
    amountPaidCents: registration.pricePaidCents,
    refundedCents: registration.refundedAmountCents ?? 0,
    ...(found.freeCancellationUntil &&
      !requested && {
        cancelledBy: (await findCancellationBlocker(registration, classEntity))
          ? ('katie' as const)
          : ('online' as const),
      }),
  };
}

/**
 * Request Registration Cancellation Cloud Function (public)
 *
 * Hands a customer's cancellation to Katie. It does NOT cancel or refund
 * anything. It:
 *
 * 1. records `cancellationRequestedAt` on the registration, which puts a
 *    "Cancel request" item on Katie's Home Inbox;
 * 2. emails Katie (ADMIN_ALERT_EMAIL) with a link to the class roster, where
 *    the existing Cancel button refunds it;
 * 3. emails the customer that the request reached us.
 *
 * The cancel page now calls `registrationPayments/cancelOwnRegistration`, which
 * refunds straight away and uses `recordCancellationRequest` below only when
 * it cannot. This function stays for cancel pages published before that: a
 * Webflow widget updates by hand, later than the functions. Their text calls it
 * a request, so it stays one. It can go once the site runs the new widget.
 *
 * After the deadline, or for a booking that does not match, it answers the
 * same `failed-precondition` either way and records nothing.
 *
 * Deployed to us-east4 via CI/CD (maple-core codebase).
 */
import {
  Functions,
  emailLinkThrottles,
  queueMail,
  throwFailedPrecondition,
  throwInvalidArgument,
} from '@maple/firebase/functions';
import { RegistrationRepository } from '@maple/firebase/database';
import {
  CANCELLATION_HAND_OFF_TEXT,
  formatCentsAsDollars,
  formatFreeCancellationDeadline,
  formatSessions,
  isPrivateHoursClass,
  formatPrivateHour,
  type CancellationHandOffReason,
  type CancellationReason,
  type Class,
  type Registration,
} from '@maple/ts/domain';
import type {
  RequestRegistrationCancellationRequest,
  RequestRegistrationCancellationResponse,
} from '@maple/ts/firebase/api-types';
import {
  findRegistrationForCancellation,
  type RegistrationForCancellation,
} from './find-registration-for-cancellation';

/** The one answer for every booking that cannot be cancelled online. */
export const NOT_CANCELLABLE =
  'We could not find a registration that can be cancelled online. Please email Katie.';

/** The class's date for an email, or the hour a private group booked. */
export function classDateText(
  classEntity: Class | undefined,
  registration: Registration
): string | undefined {
  if (!classEntity) return undefined;
  if (registration.slotStart && isPrivateHoursClass(classEntity)) {
    return formatPrivateHour(registration.slotStart, classEntity.durationMinutes);
  }
  const { dateDisplay, timeDisplay } = formatSessions(
    classEntity.sessions,
    'America/New_York'
  );
  return timeDisplay && timeDisplay !== 'Varies'
    ? `${dateDisplay} · ${timeDisplay}`
    : dateDisplay;
}

export interface CancellationMailStrings {
  ADMIN_ALERT_EMAIL?: string;
  ADMIN_PORTAL_URL?: string;
}

/** The registration by number and email, whatever its status. */
export async function requireOwnRegistration(
  data: { confirmationNumber: string; email: string },
  now: Date
): Promise<RegistrationForCancellation> {
  if (!data?.confirmationNumber?.trim()) {
    throwInvalidArgument('Confirmation number is required');
  }
  if (!data?.email?.trim()) throwInvalidArgument('Email is required');

  const found = await findRegistrationForCancellation(
    data.confirmationNumber,
    data.email,
    now
  );
  if (!found) throwFailedPrecondition(NOT_CANCELLABLE);
  return found;
}

/**
 * Hand a cancellation to Katie: record it once, then email her and the
 * customer. A second ask records and sends nothing.
 */
export async function recordCancellationRequest(
  input: {
    registration: Registration;
    classEntity: Class | undefined;
    freeCancellationUntil: Date;
    /** Why it was not refunded online, for Katie's email. */
    reason?: CancellationHandOffReason;
    /** What Square already accepted before the rest failed. */
    refundedCents?: number;
    /** The reason the customer picked on the cancel page. */
    customerReason?: CancellationReason;
  },
  strings: CancellationMailStrings,
  now: Date
): Promise<void> {
  const { registration, classEntity, freeCancellationUntil } = input;
  const recorded = await RegistrationRepository.markCancellationRequested(
    registration.id,
    now,
    input.customerReason
  );
  // Already asked (a second click, a second tab): no new email.
  if (!recorded) return;

  const className = classEntity?.name ?? 'your class';
  const deadline = formatFreeCancellationDeadline(freeCancellationUntil);
  const classDate = classDateText(classEntity, registration);

  // Each email on its own: the request is recorded and on the Inbox, so a
  // mail failure must not turn it into an error the customer retries.
  if (strings.ADMIN_ALERT_EMAIL) {
    try {
      await queueMail({
        to: strings.ADMIN_ALERT_EMAIL,
        templateName: 'registration-cancellation-request-staff',
        sender: 'maple-spruce',
        data: {
          className,
          classDate,
          customerName: registration.customerName,
          customerEmail: registration.customerEmail,
          confirmationNumber: registration.confirmationNumber,
          quantity: registration.quantity,
          amountPaid: formatCentsAsDollars(registration.pricePaidCents),
          freeCancellationUntil: deadline,
          ...(input.reason && {
            reason: CANCELLATION_HAND_OFF_TEXT[input.reason],
          }),
          ...(input.refundedCents && {
            refundedSoFar: formatCentsAsDollars(input.refundedCents),
          }),
          rosterUrl: strings.ADMIN_PORTAL_URL
            ? `${strings.ADMIN_PORTAL_URL}/classes/${registration.classId}/roster`
            : undefined,
        },
      });
    } catch (error) {
      console.error('[registration-cancellation] staff email failed', error);
    }
  }
  try {
    await queueMail({
      to: registration.customerEmail,
      templateName: 'registration-cancellation-requested',
      sender: 'maple-spruce',
      data: {
        customerName: registration.customerName,
        className,
        classDate,
        confirmationNumber: registration.confirmationNumber,
        freeCancellationUntil: deadline,
      },
    });
  } catch (error) {
    console.error('[registration-cancellation] customer email failed', error);
  }

  console.log(
    `[registration-cancellation] ${registration.id} handed to Katie (${input.reason ?? 'asked'}).`
  );
}

export async function handleRequestRegistrationCancellation(
  data: RequestRegistrationCancellationRequest,
  strings: CancellationMailStrings,
  now: Date = new Date()
): Promise<RequestRegistrationCancellationResponse> {
  const { registration, classEntity, freeCancellationUntil } =
    await requireOwnRegistration(data, now);
  if (!freeCancellationUntil) throwFailedPrecondition(NOT_CANCELLABLE);
  await recordCancellationRequest(
    { registration, classEntity, freeCancellationUntil },
    strings,
    now
  );
  return { ok: true, freeCancellationUntil: freeCancellationUntil.toISOString() };
}

export const requestRegistrationCancellation = Functions.endpoint
  .withAppCheck('enforce')
  .throttling('requestRegistrationCancellation', emailLinkThrottles())
  .usingStrings('ADMIN_ALERT_EMAIL', 'ADMIN_PORTAL_URL')
  .handle<
    RequestRegistrationCancellationRequest,
    RequestRegistrationCancellationResponse
  >((data, _context, _secrets, strings) =>
    handleRequestRegistrationCancellation(data, strings)
  );

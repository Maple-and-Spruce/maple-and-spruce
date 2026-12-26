/**
 * Cancel Own Registration (public)
 *
 * The website's cancel page: a customer cancels their own class registration
 * before its free cancellation date (two weeks before the class) and gets a
 * full refund to where they paid from. The seat reopens through the same
 * `registrations/{id}` triggers as a staff cancellation.
 *
 * It moves money without a login, so:
 * - the confirmation number AND booking email must match, and every booking
 *   that cannot be cancelled gets the same refusal;
 * - the deadline is checked here, not taken from the page;
 * - anything out of the ordinary (`onlineCancellationBlocker`), or a refund
 *   that fails, is handed to Katie and the customer is told so;
 * - one hold per registration (`claimCancellation`) stops a double click, a
 *   second tab and staff from refunding at the same moment;
 * - the refund's key is the same on every try, so if Square refunded but the
 *   save failed, trying again gets that refund back and finishes.
 */
import {
  queueMail,
  throwFailedPrecondition,
  type FunctionContext,
} from '@maple/firebase/functions';
import {
  RegistrationActivityRepository,
  RegistrationRepository,
} from '@maple/firebase/database';
import {
  NOT_CANCELLABLE,
  classDateText,
  findCancellationBlocker,
  recordCancellationRequest,
  requireOwnRegistration,
  type CancellationMailStrings,
} from '@maple/firebase/maple-functions/request-registration-cancellation';
import { Square, type SquareSecrets, type SquareStrings } from '@maple/firebase/square';
import {
  formatCentsAsDollars,
  hasOpenCancellationRequest,
  isMovedAway,
  registrationRefundParts,
  type CancellationHandOffReason,
  type Class,
  type Registration,
} from '@maple/ts/domain';
import type {
  CancelOwnRegistrationRequest,
  CancelOwnRegistrationResponse,
} from '@maple/ts/firebase/api-types';
import {
  fullRefundKey,
  refundErrorText,
  refundPayments,
  type AcceptedRefund,
} from './refund-payments';

type Strings = SquareStrings & CancellationMailStrings;

export function cancelOwnRegistration(
  data: CancelOwnRegistrationRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: Strings
): Promise<CancelOwnRegistrationResponse> {
  return cancelOwnRegistrationAt(data, secrets, strings, new Date());
}

/** The cancellation as of `now`. */
export async function cancelOwnRegistrationAt(
  data: CancelOwnRegistrationRequest,
  secrets: SquareSecrets,
  strings: Strings,
  now: Date
): Promise<CancelOwnRegistrationResponse> {
  const found = await requireOwnRegistration(data, now);
  const { classEntity, freeCancellationUntil } = found;

  const settled = settledOutcome(found.registration);
  if (settled) return settled;
  if (!freeCancellationUntil) throwFailedPrecondition(NOT_CANCELLABLE);

  const registration = await RegistrationRepository.claimCancellation(
    found.registration.id,
    now
  );
  if (!registration) return { outcome: 'in-progress' };

  try {
    // Staff moved it to another class while we were looking. It is not
    // cancelled: trying again finds the registration on the new class.
    if (isMovedAway(registration)) return { outcome: 'in-progress' };
    // The other tab, or staff, may have finished while we were looking.
    const already = settledOutcome(registration);
    if (already) return already;
    if (registration.status !== 'confirmed') {
      throwFailedPrecondition(NOT_CANCELLABLE);
    }

    const handToKatie = async (
      reason: CancellationHandOffReason,
      refundedCents = 0
    ): Promise<CancelOwnRegistrationResponse> => {
      await recordCancellationRequest(
        { registration, classEntity, freeCancellationUntil, reason, refundedCents },
        strings,
        now
      );
      return { outcome: 'requested', refundedCents };
    };

    const blocker = await findCancellationBlocker(registration, classEntity);
    if (blocker) return await handToKatie(blocker);

    const parts =
      registration.pricePaidCents > 0 ? registrationRefundParts(registration) : [];
    const { accepted, failed } =
      parts.length > 0
        ? await refundPayments(squareFor(secrets, strings), parts, (part) =>
            fullRefundKey(registration.id, part)
          )
        : { accepted: [] };
    const refundedCents = accepted.reduce((sum, r) => sum + r.amountCents, 0);

    if (failed) {
      await saveFailedRefund(registration, accepted, failed.error, now);
      return await handToKatie('refund-failed', refundedCents);
    }

    try {
      await RegistrationRepository.completeCustomerCancellation(
        registration.id,
        accepted.map((r) => ({ ...r, at: now })),
        now
      );
    } catch (error) {
      // Square has the refund but it is not on the registration yet. Another
      // try finishes it, and so does Square's own refund webhook.
      console.error(
        `[cancelOwnRegistration] ${registration.id}: refunded but not saved`,
        error
      );
      return { outcome: 'in-progress' };
    }

    await RegistrationActivityRepository.record(registration.id, {
      type: accepted.length > 0 ? 'refunded' : 'cancelled',
      at: now,
      byCustomer: true,
      fromStatus: registration.status,
      toStatus: accepted.length > 0 ? 'refunded' : 'cancelled',
      ...(accepted.length > 0 && {
        amountCents: refundedCents,
        squareRefundIds: accepted.map((r) => r.refundId),
      }),
    });
    await sendCancelledEmails(registration, classEntity, refundedCents, strings);
    return { outcome: 'cancelled', refundedCents };
  } finally {
    await RegistrationRepository.releaseCancellation(registration.id);
  }
}

function squareFor(secrets: SquareSecrets, strings: SquareStrings): Square {
  return new Square(secrets, strings);
}

/** The answer when there is nothing left to do, or undefined. */
function settledOutcome(
  registration: Registration
): CancelOwnRegistrationResponse | undefined {
  const refundedCents = registration.refundedAmountCents ?? 0;
  if (registration.status === 'cancelled' || registration.status === 'refunded') {
    return { outcome: 'cancelled', refundedCents };
  }
  // Katie has it. She may already be refunding it by hand, so no money moves.
  if (hasOpenCancellationRequest(registration)) {
    return { outcome: 'requested', refundedCents };
  }
  return undefined;
}

/**
 * Keep what did go back, and that the rest failed. A save that fails here is
 * logged, not thrown: Katie has to hear about it either way, and Square's
 * webhook records the same refunds.
 */
async function saveFailedRefund(
  registration: Registration,
  accepted: readonly AcceptedRefund[],
  error: unknown,
  at: Date
): Promise<void> {
  console.error(`[cancelOwnRegistration] ${registration.id}: refund failed`, error);
  for (const refund of accepted) {
    try {
      await RegistrationRepository.applySquareRefund(registration.id, {
        ...refund,
        at,
      });
    } catch (saveError) {
      console.error(
        `[cancelOwnRegistration] ${registration.id}: refund ${refund.refundId} not saved`,
        saveError
      );
    }
  }
  await RegistrationActivityRepository.record(registration.id, {
    type: 'refund-failed',
    at,
    byCustomer: true,
    fromStatus: registration.status,
    error: refundErrorText(error),
    ...(accepted.length > 0 && {
      amountCents: accepted.reduce((sum, r) => sum + r.amountCents, 0),
      squareRefundIds: accepted.map((r) => r.refundId),
    }),
  });
}

/**
 * The customer's confirmation, and an FYI to Katie. The cancellation is done,
 * so a mail failure is only logged.
 */
async function sendCancelledEmails(
  registration: Registration,
  classEntity: Class | undefined,
  refundedCents: number,
  strings: Strings
): Promise<void> {
  const giftCardCents =
    refundedCents > 0 && registration.squareGiftCardPaymentId
      ? (registrationRefundParts(registration).find((p) => p.kind === 'gift-card')
          ?.amountCents ?? 0)
      : 0;
  const cardCents = refundedCents - giftCardCents;
  const data = {
    customerName: registration.customerName,
    className: classEntity?.name ?? 'your class',
    classDate: classDateText(classEntity, registration),
    confirmationNumber: registration.confirmationNumber,
    ...(refundedCents > 0 && { refundAmount: formatCentsAsDollars(refundedCents) }),
    ...(cardCents > 0 && { cardRefund: formatCentsAsDollars(cardCents) }),
    ...(giftCardCents > 0 && {
      giftCardRefund: formatCentsAsDollars(giftCardCents),
    }),
  };
  const send = async (
    to: string,
    templateName: string,
    extra: Record<string, unknown>
  ): Promise<void> => {
    try {
      await queueMail({
        to,
        templateName,
        sender: 'maple-spruce',
        data: { ...data, ...extra },
      });
    } catch (error) {
      console.error(`[cancelOwnRegistration] ${templateName} not queued`, error);
    }
  };

  await send(registration.customerEmail, 'registration-cancelled', {
    ...(refundedCents > 0 &&
      registration.squareReceiptUrl && {
        receiptUrl: registration.squareReceiptUrl,
      }),
  });
  if (strings.ADMIN_ALERT_EMAIL) {
    await send(strings.ADMIN_ALERT_EMAIL, 'registration-cancelled-online-staff', {
      customerEmail: registration.customerEmail,
      quantity: registration.quantity,
      ...(strings.ADMIN_PORTAL_URL && {
        rosterUrl: `${strings.ADMIN_PORTAL_URL}/classes/${registration.classId}/roster`,
      }),
    });
  }
}

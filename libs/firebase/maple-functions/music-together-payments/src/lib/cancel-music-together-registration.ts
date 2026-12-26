/**
 * Cancel Music Together Registration (admin, MT Square account)
 *
 * Admin-only cancellation from the roster. Issues a Square refund — the
 * program's policy amount by default, or an admin-chosen partial/full amount —
 * and, critically, flips the family's scheduled installment charges to
 * `cancelled` so the Week-5 auto-charge job never runs them (the cancel-guard
 * layer of the overcharge-safety model).
 *
 * Refund amount:
 *   - `refundCents` omitted → program policy: amount paid at registration minus
 *     the $25 fee before the first class; non-refundable on/after. This is also
 *     the amount a customer self-service cancellation would use.
 *   - `refundCents` provided → that exact amount (admin discretion), validated
 *     to be an integer in [0, total captured] BEFORE any Square write.
 *
 * "Total captured" is the registration-time charge plus any installments
 * already paid. A partial/full refund is allocated greedily across those
 * captured payments (Square refunds are per-payment), so a refund can span the
 * registration charge and a paid installment. Not-yet-charged scheduled charges
 * are never "refunded" — they are cancelled so they never run.
 *
 * If Square accepts one refund and not the next, what went back is recorded on
 * the registration (`refund`), the scheduled charges are still cancelled, and
 * the registration stays open so cancelling again finishes the rest. A refund
 * already recorded is never sent again.
 *
 * Refund routes to MT's separate Square account (MT_SQUARE_KEYS).
 * Deployed to us-east4 via CI/CD (maple-square codebase).
 */
import {
  type FunctionContext,
  throwInvalidArgument,
  throwNotFound,
  throwFailedPrecondition,
} from '@maple/firebase/functions';
import {
  Square,
  type MT_SQUARE_SECRET_NAMES,
  type MT_SQUARE_STRING_NAMES,
  MT_SQUARE_KEYS,
} from '@maple/firebase/square';
import {
  MusicTogetherRegistrationRepository,
  MusicTogetherSectionRepository,
  MusicTogetherScheduledChargeRepository,
} from '@maple/firebase/database';
import {
  mtRefundCents,
  mtSectionFirstSessionAt,
  mtTotalCapturedCents,
  mtAllocateRefund,
  mtInstallmentRefundIdempotencyKey,
  mtRefundedCents,
  formatCentsAsDollars,
  type MtAcceptedRefund,
  type MtCapturedPayment,
  type MusicTogetherScheduledCharge,
} from '@maple/ts/domain';
import type {
  CancelMusicTogetherRegistrationRequest,
  CancelMusicTogetherRegistrationResponse,
} from '@maple/ts/firebase/api-types';

export async function cancelMusicTogetherRegistration(
  data: CancelMusicTogetherRegistrationRequest,
  _context: FunctionContext,
  secrets: Record<(typeof MT_SQUARE_SECRET_NAMES)[number], string>,
  strings: Record<(typeof MT_SQUARE_STRING_NAMES)[number], string>
): Promise<CancelMusicTogetherRegistrationResponse> {
  if (!data.registrationId) {
    throwInvalidArgument('Registration ID is required');
  }

  const registration = await MusicTogetherRegistrationRepository.findById(
    data.registrationId
  );
  if (!registration) {
    throwNotFound('Music Together registration', data.registrationId);
  }
  if (
    registration.status === 'cancelled' ||
    registration.status === 'refunded'
  ) {
    throwFailedPrecondition(
      `Registration is already ${registration.status}`
    );
  }

  // All charges for this registration — needed both to compute what's been
  // captured (paid installments are refundable) and, later, to cancel the
  // still-scheduled ones (the cancel-guard).
  const charges =
    await MusicTogetherScheduledChargeRepository.findByRegistrationId(
      data.registrationId
    );

  // Captured payments a refund can draw against, in order: the
  // registration-time charge first, then paid installments by installment
  // number. Refunds allocate greedily across these.
  const paidCharges = charges
    .filter((c) => c.status === 'paid' && !!c.squarePaymentId)
    .sort((a, b) => a.installmentNumber - b.installmentNumber);
  const capturedPayments: MtCapturedPayment[] = [];
  if (registration.squarePaymentId) {
    capturedPayments.push({
      squarePaymentId: registration.squarePaymentId,
      amountCents: registration.pricePaidCents,
    });
  }
  for (const charge of paidCharges) {
    capturedPayments.push({
      squarePaymentId: charge.squarePaymentId as string,
      amountCents: charge.amountCents,
    });
  }
  const totalCaptured = mtTotalCapturedCents(capturedPayments);

  // Resolve the refund amount. Validate BEFORE any Square write so an invalid
  // amount never reaches the payments API.
  let requestedRefundCents: number;
  if (data.refundCents === undefined && registration.refund) {
    // An earlier cancel started a refund: finish that one.
    requestedRefundCents = registration.refund.requestedCents;
  } else if (data.refundCents === undefined) {
    // Policy default (also the customer self-service amount).
    const section = await MusicTogetherSectionRepository.findById(
      registration.sectionId
    );
    const firstClassAt = section
      ? mtSectionFirstSessionAt(section)
      : undefined;
    // Policy is based on the registration-time charge; clamp to what's
    // actually captured for safety.
    requestedRefundCents = Math.min(
      mtRefundCents(registration.pricePaidCents, firstClassAt, new Date()),
      totalCaptured
    );
  } else {
    if (!Number.isInteger(data.refundCents) || data.refundCents < 0) {
      throwInvalidArgument(
        'Refund amount must be a non-negative whole number of cents'
      );
    }
    if (data.refundCents > totalCaptured) {
      throwInvalidArgument(
        `Refund amount (${data.refundCents}¢) exceeds the amount captured (${totalCaptured}¢)`
      );
    }
    requestedRefundCents = data.refundCents;
  }

  // Issue the refund(s), allocated across the captured payments.
  const allocations = mtAllocateRefund(
    capturedPayments,
    requestedRefundCents
  );
  const accepted: MtAcceptedRefund[] = [...(registration.refund?.accepted ?? [])];

  // Money an earlier try sent back cannot be taken back or split differently.
  const fitsEarlierRefunds = accepted.every((done) =>
    allocations.some(
      (a) =>
        a.squarePaymentId === done.squarePaymentId &&
        a.amountCents === done.amountCents
    )
  );
  if (!fitsEarlierRefunds) {
    const done = formatCentsAsDollars(mtRefundedCents(registration.refund));
    throwFailedPrecondition(
      `${done} has already been refunded. Enter ${done} to cancel without refunding more.`
    );
  }

  const remaining = allocations.filter(
    (a) => !accepted.some((done) => done.squarePaymentId === a.squarePaymentId)
  );
  if (remaining.length > 0) {
    const square = new Square(secrets, strings, MT_SQUARE_KEYS);
    for (const allocation of remaining) {
      try {
        const refund = await square.paymentsService.refundPayment({
          paymentId: allocation.squarePaymentId,
          amountCents: allocation.amountCents,
          // Stable, so a retried cancel gets the original refund back instead
          // of a second one. The registration charge keeps its original key;
          // each installment has its own.
          idempotencyKey:
            allocation.squarePaymentId === registration.squarePaymentId
              ? `mtrefund-${data.registrationId}`
              : mtInstallmentRefundIdempotencyKey(
                  data.registrationId,
                  allocation.squarePaymentId
                ),
          reason: 'Music Together registration cancelled',
        });
        if (refund.status === 'REJECTED' || refund.status === 'FAILED') {
          throw new RefundRefusedError(
            `Square answered ${refund.status} to the refund`
          );
        }
        accepted.push({
          squarePaymentId: allocation.squarePaymentId,
          squareRefundId: refund.refundId,
          amountCents: allocation.amountCents,
        });
      } catch (error) {
        const detail = refundErrorText(error);
        // Nothing moved at all: leave the registration exactly as it was.
        // Otherwise the family has, or may have, money back, so they must not
        // be charged again and staff must be able to see it.
        const refused = isRefundRefused(error);
        if (accepted.length > 0 || registration.refund || !refused) {
          await cancelScheduledCharges(charges);
          await MusicTogetherRegistrationRepository.update({
            id: data.registrationId,
            refund: {
              requestedCents: requestedRefundCents,
              accepted,
              error: detail,
            },
          });
        }
        const refunded = mtRefundedCents({ accepted });
        const soFar =
          refunded > 0
            ? `${formatCentsAsDollars(refunded)} has been refunded so far. `
            : '';
        const amount = formatCentsAsDollars(allocation.amountCents);
        throwFailedPrecondition(
          refused
            ? `${soFar}The ${amount} refund failed (${detail}). Try again with the same total, ` +
                `or refund it in Square and then cancel here with ${formatCentsAsDollars(refunded)}.`
            : `${soFar}The ${amount} refund may or may not have gone through (${detail}). ` +
                'Try again with the same total. It will not be refunded twice.'
        );
      }
      // Recorded one by one, so a crash before the next one loses nothing.
      await MusicTogetherRegistrationRepository.update({
        id: data.registrationId,
        refund: { requestedCents: requestedRefundCents, accepted: [...accepted] },
      });
    }
  }

  // Cancel any still-scheduled future charges so the auto-charge job skips
  // them. Already-paid/failed charges are left as-is for the record.
  const cancelledChargeCount = await cancelScheduledCharges(charges);

  const status = accepted.length > 0 ? 'refunded' : 'cancelled';
  await MusicTogetherRegistrationRepository.update({
    id: data.registrationId,
    status,
    ...(accepted.length > 0 && {
      refund: { requestedCents: requestedRefundCents, accepted },
    }),
  });

  const refundIds = accepted.map((r) => r.squareRefundId);
  return {
    registrationId: data.registrationId,
    status,
    refundCents: mtRefundedCents({ accepted }),
    refundId: refundIds[0],
    refundIds: refundIds.length > 0 ? refundIds : undefined,
    cancelledChargeCount,
  };
}

/** Cancels every charge still to come and returns how many there were. */
async function cancelScheduledCharges(
  charges: readonly MusicTogetherScheduledCharge[]
): Promise<number> {
  const scheduled = charges.filter((c) => c.status === 'scheduled');
  for (const charge of scheduled) {
    await MusicTogetherScheduledChargeRepository.update({
      id: charge.id,
      status: 'cancelled',
      resolvedAt: new Date(),
    });
  }
  return scheduled.length;
}

class RefundRefusedError extends Error {}

/** The parts of the Square SDK's error read here. */
interface SquareErrorShape {
  statusCode?: unknown;
  errors?: { code?: string; detail?: string }[];
}

/**
 * Whether Square plainly refused, so no money moved. A timeout or a server
 * error is not that, and neither is a reused key: it means an earlier refund
 * was already asked for under it.
 */
function isRefundRefused(error: unknown): boolean {
  if (error instanceof RefundRefusedError) return true;
  const { statusCode, errors } = (error ?? {}) as SquareErrorShape;
  return (
    typeof statusCode === 'number' &&
    statusCode >= 400 &&
    statusCode < 500 &&
    ![408, 409, 429].includes(statusCode) &&
    !errors?.some((e) => e.code === 'IDEMPOTENCY_KEY_REUSED')
  );
}

/** Square's own words, without the raw response the SDK's message carries. */
function refundErrorText(error: unknown): string {
  const square = ((error ?? {}) as SquareErrorShape).errors?.[0];
  const text =
    square?.detail ??
    square?.code ??
    (error instanceof Error ? error.message : String(error));
  return text.replace(/\.$/, '').slice(0, 300);
}

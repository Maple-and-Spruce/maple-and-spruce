/**
 * Cancel Registration
 *
 * Admin-only endpoint for cancelling a registration with optional Square refund,
 * and for refunding one that was cancelled without a refund. What staff chose,
 * and any refund that failed, is kept in the registration's history.
 */
import {
  type FunctionContext,
  throwFailedPrecondition,
  throwInvalidArgument,
  throwNotFound,
} from '@maple/firebase/functions';
import {
  RegistrationActivityRepository,
  RegistrationRepository,
} from '@maple/firebase/database';
import { Square, type SquareSecrets, type SquareStrings } from '@maple/firebase/square';
import {
  allocateRefundParts,
  canRefundRegistration,
  formatCentsAsDollars,
  isMovedAway,
  refundAmountError,
  refundableAmountCents,
  registrationRefundParts,
  type CreateRegistrationActivityInput,
  type Registration,
} from '@maple/ts/domain';
import type {
  CancelRegistrationRequest,
  CancelRegistrationResponse,
} from '@maple/ts/firebase/api-types';
import {
  fullRefundKey,
  isRefundRefused,
  refundErrorText,
  refundPayments,
} from './refund-payments';

export async function cancelRegistration(
  data: CancelRegistrationRequest,
  context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings
): Promise<CancelRegistrationResponse> {
  // The `registrationValidation` Vest suite covers registration form
  // fields (classId, customerName/Email/Phone, quantity, notes). None
  // of those are part of the cancel payload ({id, refund?}), so the
  // suite is not applicable here — the entity was already validated
  // when it was created. We keep narrow type/status guards instead.
  if (!data.id) {
    throwInvalidArgument('Registration ID is required');
  }
  for (const flag of ['refund', 'refundedInSquare'] as const) {
    if (data[flag] !== undefined && typeof data[flag] !== 'boolean') {
      throwInvalidArgument(`${flag} must be true or false`);
    }
  }
  if (data.refund && data.refundedInSquare) {
    throwInvalidArgument(
      'Choose either a refund or already refunded in Square, not both'
    );
  }
  if (data.refundCents !== undefined && !data.refund) {
    throwInvalidArgument('A refund amount needs a refund');
  }
  if (
    data.refundCents !== undefined &&
    typeof data.refundCents !== 'number'
  ) {
    throwInvalidArgument('refundCents must be a number');
  }

  if (!(await RegistrationRepository.findById(data.id))) {
    throwNotFound('Registration', data.id);
  }

  // One cancellation at a time: the customer may be cancelling it on the
  // website right now. What follows works from the registration as it is
  // once we hold it.
  const registration = await RegistrationRepository.claimCancellation(data.id);
  if (!registration) {
    throwFailedPrecondition(
      'Someone is cancelling this registration right now. Wait a minute, then open it again.'
    );
  }
  try {
    return await cancelClaimed(registration, data, context, secrets, strings);
  } finally {
    await RegistrationRepository.releaseCancellation(data.id);
  }
}

async function cancelClaimed(
  registration: Registration,
  data: CancelRegistrationRequest,
  context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings
): Promise<CancelRegistrationResponse> {
  if (registration.status === 'refunded') {
    throwFailedPrecondition('Registration is already refunded');
  }
  // A cancelled registration can still have its money returned.
  if (registration.status === 'cancelled') {
    await assertCancelledCanBeSettled(registration, data);
  }

  // A refund amount below what is left makes this a partial refund. The
  // registration is still cancelled; what is left can go back later.
  const leftCents = refundableAmountCents(registration);
  if (data.refundCents !== undefined && leftCents > 0) {
    const problem = refundAmountError(data.refundCents, leftCents);
    if (problem) throwInvalidArgument(problem);
  }
  const partialCents =
    data.refund &&
    data.refundCents !== undefined &&
    data.refundCents < leftCents
      ? data.refundCents
      : undefined;

  const record = (
    activity: Omit<
      CreateRegistrationActivityInput,
      'at' | 'actorUid' | 'actorEmail' | 'fromStatus'
    >
  ): Promise<void> =>
    RegistrationActivityRepository.record(registration.id, {
      ...activity,
      at: new Date(),
      fromStatus: registration.status,
      ...(context.uid && { actorUid: context.uid }),
      ...(context.email && { actorEmail: context.email }),
    });

  // Already refunded in the Square dashboard: record it, no Square call.
  if (data.refundedInSquare) {
    const updated = await RegistrationRepository.markRefundedInSquare(
      registration
    );
    await record({
      type: 'recorded-refunded-in-square',
      toStatus: 'refunded',
      amountCents: updated.refundedAmountCents,
    });
    return { registration: updated };
  }

  let refundId: string | undefined;
  let refundedAmountCents: number | undefined;
  let refundedNowCents = 0;

  // Paid partly or wholly by gift card (#301): refund each payment to
  // where it came from. A registration paid by card alone never has
  // `squareGiftCardPaymentId` and takes the original path below.
  if (data.refund && registration.squareGiftCardPaymentId) {
    if (!canRefundRegistration(registration)) {
      throwFailedPrecondition(
        `Cannot refund a registration with status '${registration.status}'`
      );
    }
    const square = new Square(secrets, strings);
    const result = await refundGiftCardRegistration(
      square,
      registration,
      record,
      partialCents
    );
    const refundedAt = new Date();
    if (partialCents !== undefined) {
      const updated = await RegistrationRepository.update({
        id: data.id,
        status: 'cancelled',
        lastRefundAt: refundedAt,
        refundedAmountCents: result.refundedAmountCents,
        squareRefundIds: result.squareRefundIds,
      });
      await record({
        type: 'refunded',
        toStatus: 'cancelled',
        amountCents: partialCents,
        squareRefundIds: result.refundIds,
      });
      return { registration: updated, refundId: result.refundIds[0] };
    }
    const updated = await RegistrationRepository.update({
      id: data.id,
      status: 'refunded',
      refundedAt,
      lastRefundAt: refundedAt,
      refundedAmountCents: result.refundedAmountCents,
      squareRefundId: result.refundIds[0],
      squareRefundIds: result.squareRefundIds,
    });
    await record({
      type: 'refunded',
      toStatus: 'refunded',
      amountCents: refundableAmountCents(registration),
      squareRefundIds: result.refundIds,
    });
    return { registration: updated, refundId: result.refundIds[0] };
  }

  // Process refund if requested and payment exists
  if (data.refund && registration.squarePaymentId) {
    if (!canRefundRegistration(registration)) {
      throwFailedPrecondition(
        `Cannot refund a registration with status '${registration.status}'`
      );
    }

    const square = new Square(secrets, strings);

    // Part of it may already have gone back from the Square dashboard.
    const amountCents = partialCents ?? leftCents;
    const parts = [
      {
        paymentId: registration.squarePaymentId,
        amountCents,
        kind: 'card' as const,
      },
    ];
    const freshKey = () => `refund-${data.id}-${Date.now()}`;
    // The customer tried to cancel online and it came to us. If Square never
    // answered that try, its refund may exist, so ask under the same key
    // first. Only when Square plainly refused is a new refund made.
    const pickUpOnlineTry =
      registration.cancellationRequestedAt !== undefined &&
      !registration.refundedAmountCents &&
      partialCents === undefined;
    let result = await refundPayments(square, parts, (part) =>
      pickUpOnlineTry ? fullRefundKey(data.id, part) : freshKey()
    );
    if (pickUpOnlineTry && result.failed && isRefundRefused(result.failed.error)) {
      result = await refundPayments(square, parts, freshKey);
    }
    const { accepted, failed } = result;
    if (failed) {
      await record({ type: 'refund-failed', error: refundErrorText(failed.error) });
      throw failed.error;
    }
    refundId = accepted[0].refundId;
    refundedNowCents = accepted[0].amountCents;
    refundedAmountCents =
      (registration.refundedAmountCents ?? 0) + refundedNowCents;
  }

  // Update registration status. The refund's time and amount are kept so
  // instructor payouts can tell a refund before a statement was paid from
  // one after. The id also goes in `squareRefundIds`, so Square's
  // `refund.*` webhook for this same refund is recognised as already
  // counted rather than added a second time.
  //
  // A partial refund leaves it `cancelled` with no `refundedAt`: the seat
  // is given up but the registration is not refunded, so the rest can
  // still go back, and payouts do not treat it as fully refunded.
  const refunded = Boolean(data.refund && refundId);
  const fullyRefunded = refunded && partialCents === undefined;
  const refundedAt = new Date();
  const updated = await RegistrationRepository.update({
    id: data.id,
    status: fullyRefunded ? 'refunded' : 'cancelled',
    ...(refunded &&
      refundId && {
        ...(fullyRefunded && { refundedAt, squareRefundId: refundId }),
        lastRefundAt: refundedAt,
        refundedAmountCents,
        squareRefundIds: [...(registration.squareRefundIds ?? []), refundId],
      }),
  });

  if (refunded && refundId) {
    await record({
      type: 'refunded',
      toStatus: fullyRefunded ? 'refunded' : 'cancelled',
      amountCents: refundedNowCents,
      squareRefundIds: [refundId],
    });
  } else {
    await record({ type: 'cancelled', toStatus: 'cancelled' });
  }

  return {
    registration: updated,
    refundId,
  };
}

/**
 * Whether a registration that is already cancelled can be refunded, or
 * recorded as refunded. Cancelling it a second time means nothing, so one of
 * the two has to be asked for.
 *
 * A registration moved to another class leaves its cancelled original on the
 * same Square payment. Refunding the original would refund the seat the
 * customer now holds, so a payment shared with another registration is
 * refused. Recording a refund made in Square is still allowed for POS sales,
 * where sharing a payment is normal.
 */
async function assertCancelledCanBeSettled(
  registration: Registration,
  data: CancelRegistrationRequest
): Promise<void> {
  if (!data.refund && !data.refundedInSquare) {
    throwFailedPrecondition('Registration is already cancelled');
  }
  if (isMovedAway(registration)) {
    throwFailedPrecondition(
      'This registration was moved to another class and its payment went with it. Refund that one instead.'
    );
  }
  if (!registration.squarePaymentId) {
    throwFailedPrecondition('Nothing was paid on this registration');
  }
  if (refundableAmountCents(registration) <= 0) {
    throwFailedPrecondition('This registration has already been refunded');
  }
  if (data.refundedInSquare && registration.source === 'pos') return;

  const onPayment = await RegistrationRepository.findAllBySquarePaymentId(
    registration.squarePaymentId
  );
  if (onPayment.some((r) => r.id !== registration.id && !isMovedAway(r))) {
    throwFailedPrecondition(
      'Another registration shares this payment, so it cannot be refunded here. ' +
        'If this one was moved to another class, refund that one instead. ' +
        'Otherwise refund it in Square.'
    );
  }
}

/**
 * Refund a registration that a gift card paid for, in part or in full: the
 * card's share back to the card, the gift card's share back onto the gift
 * card. The studio-covered class certificate amount was never paid by anyone,
 * so it is not refunded.
 *
 * Idempotency keys are derived from the registration, so running it again
 * after a partial failure gets the same refunds back from Square rather than
 * refunding twice, and a refund already recorded is not counted twice.
 *
 * If one refund goes through and the next fails, what did go back is recorded
 * (the registration stays active) and the admin is told what is left to
 * refund by hand.
 */
async function refundGiftCardRegistration(
  square: Square,
  registration: Registration,
  record: (
    activity: Pick<
      CreateRegistrationActivityInput,
      'type' | 'amountCents' | 'squareRefundIds' | 'error'
    >
  ) => Promise<void>,
  /** Refund only this much, card first. Omit to refund everything. */
  partialCents?: number
): Promise<{
  refundIds: string[];
  squareRefundIds: string[];
  refundedAmountCents: number;
}> {
  const known = registration.squareRefundIds ?? [];
  const squareRefundIds = [...known];
  const refundIds: string[] = [];
  let refundedAmountCents = registration.refundedAmountCents ?? 0;

  const parts =
    partialCents === undefined
      ? registrationRefundParts(registration)
      : allocateRefundParts(registrationRefundParts(registration), partialCents);
  const { accepted, failed } = await refundPayments(square, parts, (part) =>
    // A full refund's key is stable, so a retry after a partial failure
    // gets the same refunds back. A partial one is not repeatable that
    // way: a second, later partial refund of the same amount is real.
    partialCents === undefined
      ? fullRefundKey(registration.id, part)
      : // Kept short: Square refuses a key over 45 characters.
        `refund-${registration.id}-${part.kind === 'card' ? 'c' : 'g'}-${Date.now()}`
  );
  for (const refund of accepted) {
    refundIds.push(refund.refundId);
    if (!squareRefundIds.includes(refund.refundId)) {
      squareRefundIds.push(refund.refundId);
      refundedAmountCents += refund.amountCents;
    }
  }

  if (failed) {
    if (squareRefundIds.length > known.length) {
      await RegistrationRepository.update({
        id: registration.id,
        refundedAmountCents,
        lastRefundAt: new Date(),
        squareRefundIds,
      });
    }
    await record({
      type: 'refund-failed',
      error: refundErrorText(failed.error),
      ...(refundedAmountCents > 0 && {
        amountCents: refundedAmountCents,
        squareRefundIds,
      }),
    });
    const { part, error } = failed;
    const detail = error instanceof Error ? error.message : String(error);
    const where = part.kind === 'gift-card' ? 'gift card' : 'card';
    const done =
      refundIds.length > 0
        ? `${formatCentsAsDollars(refundedAmountCents)} has been refunded so far. `
        : '';
    throwFailedPrecondition(
      `${done}The ${formatCentsAsDollars(part.amountCents)} refund to the ${where} failed (${detail}). ` +
        'Try again, or refund it in Square and then mark the registration refunded in Square.'
    );
  }

  return { refundIds, squareRefundIds, refundedAmountCents };
}

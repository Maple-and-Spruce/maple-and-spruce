/**
 * Cancel Registration Cloud Function
 *
 * Admin-only endpoint for cancelling a registration with optional Square refund,
 * and for refunding one that was cancelled without a refund. What staff chose,
 * and any refund that failed, is kept in the registration's history.
 * Deployed to us-east4 via CI/CD pipeline.
 */
import {
  Functions,
  Role,
  throwFailedPrecondition,
  throwInvalidArgument,
  throwNotFound,
} from '@maple/firebase/functions';
import {
  RegistrationActivityRepository,
  RegistrationRepository,
} from '@maple/firebase/database';
import {
  Square,
  SQUARE_SECRET_NAMES,
  SQUARE_STRING_NAMES,
} from '@maple/firebase/square';
import {
  canRefundRegistration,
  formatCentsAsDollars,
  refundableAmountCents,
  registrationRefundParts,
  type CreateRegistrationActivityInput,
  type Registration,
} from '@maple/ts/domain';
import type {
  CancelRegistrationRequest,
  CancelRegistrationResponse,
} from '@maple/ts/firebase/api-types';

export const cancelRegistration = Functions.endpoint
  .usingSecrets(...SQUARE_SECRET_NAMES)
  .usingStrings(...SQUARE_STRING_NAMES)
  .requiringRole([Role.Admin, Role.Clerk])
  .handle<CancelRegistrationRequest, CancelRegistrationResponse>(
    async (data, context, secrets, strings) => {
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

      // Look up the registration
      const registration = await RegistrationRepository.findById(data.id);
      if (!registration) {
        throwNotFound('Registration', data.id);
      }

      if (registration.status === 'refunded') {
        throwFailedPrecondition('Registration is already refunded');
      }
      // A cancelled registration can still have its money returned.
      if (registration.status === 'cancelled') {
        await assertCancelledCanBeSettled(registration, data);
      }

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
        const square = new Square(
          secrets as typeof secrets &
            Record<(typeof SQUARE_SECRET_NAMES)[number], string>,
          strings as typeof strings &
            Record<(typeof SQUARE_STRING_NAMES)[number], string>
        );
        const result = await refundGiftCardRegistration(
          square,
          registration,
          record
        );
        const refundedAt = new Date();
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

        const square = new Square(
          secrets as typeof secrets &
            Record<(typeof SQUARE_SECRET_NAMES)[number], string>,
          strings as typeof strings &
            Record<(typeof SQUARE_STRING_NAMES)[number], string>
        );

        // Part of it may already have gone back from the Square dashboard.
        const amountCents = refundableAmountCents(registration);
        try {
          const refundResult = await square.paymentsService.refundPayment({
            paymentId: registration.squarePaymentId,
            amountCents,
            idempotencyKey: `refund-${data.id}-${Date.now()}`,
            reason: 'Registration cancelled by admin',
          });
          refundId = refundResult.refundId;
          refundedNowCents = refundResult.amountCents || amountCents;
        } catch (error) {
          await record({ type: 'refund-failed', error: messageOf(error) });
          throw error;
        }
        refundedAmountCents =
          (registration.refundedAmountCents ?? 0) + refundedNowCents;
      }

      // Update registration status. The refund's time and amount are kept so
      // instructor payouts can tell a refund before a statement was paid from
      // one after. The id also goes in `squareRefundIds`, so Square's
      // `refund.*` webhook for this same refund is recognised as already
      // counted rather than added a second time.
      const refunded = Boolean(data.refund && refundId);
      const refundedAt = new Date();
      const updated = await RegistrationRepository.update({
        id: data.id,
        status: refunded ? 'refunded' : 'cancelled',
        ...(refunded &&
          refundId && {
            refundedAt,
            lastRefundAt: refundedAt,
            refundedAmountCents,
            squareRefundId: refundId,
            squareRefundIds: [...(registration.squareRefundIds ?? []), refundId],
          }),
      });

      if (refunded && refundId) {
        await record({
          type: 'refunded',
          toStatus: 'refunded',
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
  );

/** A refund error's text, kept short enough for the history. */
function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 500);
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
  if (onPayment.some((r) => r.id !== registration.id)) {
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
  ) => Promise<void>
): Promise<{
  refundIds: string[];
  squareRefundIds: string[];
  refundedAmountCents: number;
}> {
  const known = registration.squareRefundIds ?? [];
  const squareRefundIds = [...known];
  const refundIds: string[] = [];
  let refundedAmountCents = registration.refundedAmountCents ?? 0;

  for (const part of registrationRefundParts(registration)) {
    try {
      const refund = await square.paymentsService.refundPayment({
        paymentId: part.paymentId,
        amountCents: part.amountCents,
        idempotencyKey: `refund-${registration.id}-${part.kind}`,
        reason: 'Registration cancelled by admin',
      });
      refundIds.push(refund.refundId);
      if (!squareRefundIds.includes(refund.refundId)) {
        squareRefundIds.push(refund.refundId);
        refundedAmountCents += refund.amountCents || part.amountCents;
      }
    } catch (error) {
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
        error: messageOf(error),
        ...(refundedAmountCents > 0 && {
          amountCents: refundedAmountCents,
          squareRefundIds,
        }),
      });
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
  }

  return { refundIds, squareRefundIds, refundedAmountCents };
}

/**
 * The Square side of refunding a class registration, shared by staff
 * (`cancelRegistration`) and customers (`cancelOwnRegistration`).
 */
import type { Square } from '@maple/firebase/square';
import type { RegistrationRefundPart } from '@maple/ts/domain';

/**
 * Shown on the refund in Square. One text for both callers on purpose: Square
 * refuses a repeated idempotency key whose request differs in any way, so a
 * refund a customer started could not be picked up by staff otherwise. Who did
 * it is in the registration's history.
 */
const REFUND_REASON = 'Class registration cancelled';

/**
 * The key for refunding one payment of a registration in full. It is the same
 * every time, so asking again after a crash or a lost answer gets the first
 * refund back from Square rather than a second one.
 */
export function fullRefundKey(
  registrationId: string,
  part: Pick<RegistrationRefundPart, 'kind'>
): string {
  return `refund-${registrationId}-${part.kind}`;
}

export interface AcceptedRefund {
  refundId: string;
  amountCents: number;
}

export interface RefundPaymentsResult {
  /** The refunds Square accepted, in order. */
  accepted: AcceptedRefund[];
  /** The part that failed. Nothing after it was tried. */
  failed?: { part: RegistrationRefundPart; error: unknown };
}

/**
 * Refund each part to where it was paid from, stopping at the first failure.
 * Never throws: money may already have gone back, so the caller has to record
 * what was accepted either way. A refund is normally PENDING at first, which
 * counts as accepted; one Square answers as REJECTED or FAILED does not.
 */
export async function refundPayments(
  square: Square,
  parts: readonly RegistrationRefundPart[],
  idempotencyKeyFor: (part: RegistrationRefundPart) => string
): Promise<RefundPaymentsResult> {
  const accepted: AcceptedRefund[] = [];
  for (const part of parts) {
    try {
      const refund = await square.paymentsService.refundPayment({
        paymentId: part.paymentId,
        amountCents: part.amountCents,
        idempotencyKey: idempotencyKeyFor(part),
        reason: REFUND_REASON,
      });
      if (refund.status === 'REJECTED' || refund.status === 'FAILED') {
        throw new RefundRefusedError(`Square answered ${refund.status} to the refund`);
      }
      accepted.push({
        refundId: refund.refundId,
        amountCents: refund.amountCents || part.amountCents,
      });
    } catch (error) {
      return { accepted, failed: { part, error } };
    }
  }
  return { accepted };
}

class RefundRefusedError extends Error {}

/**
 * Whether Square plainly refused the refund, so no money moved. A timeout or a
 * server error is not that: the refund may have gone through.
 */
export function isRefundRefused(error: unknown): boolean {
  if (error instanceof RefundRefusedError) return true;
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return (
    typeof status === 'number' &&
    status >= 400 &&
    status < 500 &&
    ![408, 409, 429].includes(status)
  );
}

/** A refund error's text, kept short enough for the history. */
export function refundErrorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, 500);
}

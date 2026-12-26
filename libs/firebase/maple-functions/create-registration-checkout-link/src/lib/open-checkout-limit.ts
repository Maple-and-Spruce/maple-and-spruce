/**
 * How many hosted checkouts one visitor may start in a short time.
 *
 * Each one holds seats until it is paid or the stale-hold job frees it, so the
 * window matches that job's 15 minutes. Only checkouts that really hold seats
 * count: one that fails is given back. Like the request throttles it fails
 * open, so a counter error never stops a family registering (ADR-037).
 */
import { RequestThrottleRepository } from '@maple/firebase/database';
import { hashThrottleKey, type FunctionContext } from '@maple/firebase/functions';
import { HttpsError } from 'firebase-functions/v2/https';

/** Room for a parent booking several classes in one sitting. */
export const OPEN_CHECKOUT_LIMIT = { limit: 3, windowSeconds: 15 * 60 } as const;

export const TOO_MANY_CHECKOUTS_MESSAGE =
  'You have started several checkouts. Please finish paying for those, or try again in 15 minutes.';

/** Run `start`, counting it against the visitor only if it succeeds. */
export async function withinOpenCheckoutLimit<T>(
  context: Pick<FunctionContext, 'trustedIp'>,
  start: () => Promise<T>
): Promise<T> {
  if (!context.trustedIp) return start();
  const id = `hostedCheckout:ip:${hashThrottleKey(context.trustedIp)}`;
  const { limit, windowSeconds } = OPEN_CHECKOUT_LIMIT;
  // One clock for the count and the release, so both land in one window.
  const now = Date.now();

  let counted = false;
  let allowed = true;
  try {
    ({ allowed } = await RequestThrottleRepository.hit(id, limit, windowSeconds, now));
    counted = true;
  } catch (error) {
    console.error('[throttle] open checkout counter unavailable', error);
  }
  if (!allowed) {
    console.warn(
      JSON.stringify({ event: 'throttled', scope: 'hostedCheckout', rule: 'open' })
    );
    throw new HttpsError('resource-exhausted', TOO_MANY_CHECKOUTS_MESSAGE);
  }

  try {
    return await start();
  } catch (error) {
    if (counted) {
      await RequestThrottleRepository.release(id, windowSeconds, now).catch((releaseError) =>
        console.error('[throttle] open checkout release failed', releaseError)
      );
    }
    throw error;
  }
}

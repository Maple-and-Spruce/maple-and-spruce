/**
 * The PIN on the public `/hours` page.
 *
 * Six digits are guessable without a limit, so only a few wrong ones are
 * allowed: per visitor, and across everyone for the day. Each try is counted
 * before it is checked and released if it was right, so a burst of guesses
 * sent at once cannot get past the limit. Unlike the request throttles this
 * does not fail open: with no counter there is no answer.
 */
import { RequestThrottleRepository, WorkShiftSettingsRepository } from '@maple/firebase/database';
import { hashThrottleKey, type FunctionContext } from '@maple/firebase/functions';
import { HttpsError } from 'firebase-functions/v2/https';

export const PIN_LIMITS = {
  perVisitor: { limit: 5, windowSeconds: 15 * 60 },
  everyone: { limit: 30, windowSeconds: 24 * 60 * 60 },
} as const;

const WRONG_PIN = 'That PIN is not right.';
const LOCKED_OUT = 'Too many wrong PINs. Try again later, or ask David or Katie.';

export async function requirePin(pin: unknown, context: FunctionContext): Promise<void> {
  if (typeof pin !== 'string' || !/^\d{1,12}$/.test(pin)) {
    throw new HttpsError('permission-denied', WRONG_PIN);
  }
  const buckets = [
    {
      id: `workShiftPin:ip:${hashThrottleKey(context.trustedIp ?? 'unknown')}`,
      ...PIN_LIMITS.perVisitor,
    },
    { id: 'workShiftPin:all:all', ...PIN_LIMITS.everyone },
  ];
  // One clock for the count and the release, so both land in one window.
  const now = Date.now();

  for (const { id, limit, windowSeconds } of buckets) {
    const { allowed } = await RequestThrottleRepository.hit(id, limit, windowSeconds, now);
    if (!allowed) {
      console.warn(JSON.stringify({ event: 'work_shift_pin_locked', bucket: id.split(':')[1] }));
      throw new HttpsError('resource-exhausted', LOCKED_OUT);
    }
  }
  if (!(await WorkShiftSettingsRepository.isPin(pin))) {
    throw new HttpsError('permission-denied', WRONG_PIN);
  }
  for (const { id, windowSeconds } of buckets) {
    await RequestThrottleRepository.release(id, windowSeconds, now);
  }
}

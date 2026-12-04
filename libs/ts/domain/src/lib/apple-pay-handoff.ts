/**
 * The messages between the class page and the Apple Pay window.
 *
 * Apple Pay runs in a window on the admin app's domain (the one registered
 * with Apple), and the class page on the Webflow site does the charging. The
 * two talk by `postMessage`:
 *
 *   window → page   APPLE_PAY_STATUS  how far the window got (for analytics)
 *   window → page   APPLE_PAY_TOKEN   Apple Pay approved; here is the token
 *   page → window   APPLE_PAY_RECEIVED  the page has the token and is paying
 *   page → window   APPLE_PAY_RESULT    the registration went through, or why not
 *
 * The window must not say "paid" on its own: Apple approving a payment is not
 * the charge, and the page can still refuse (a form field, the browser check,
 * a decline). It waits for APPLE_PAY_RESULT and says what the page said.
 */

/** How far the Apple Pay window got, reported to the page for analytics. */
export type ApplePayWindowStep =
  /** The Apple Pay button is showing. */
  | 'ready'
  /** Square says Apple Pay cannot run on this device or browser. */
  | 'unavailable'
  /** Square's script did not load. */
  | 'sdk_failed'
  /** The buyer closed the Apple Pay sheet. */
  | 'cancelled'
  /** Apple Pay finished without approving the payment. */
  | 'not_authorized';

export const APPLE_PAY_MESSAGE = {
  status: 'APPLE_PAY_STATUS',
  token: 'APPLE_PAY_TOKEN',
  received: 'APPLE_PAY_RECEIVED',
  result: 'APPLE_PAY_RESULT',
} as const;

export type ApplePayWindowMessage =
  | { type: typeof APPLE_PAY_MESSAGE.status; step: ApplePayWindowStep }
  | { type: typeof APPLE_PAY_MESSAGE.token; token: string };

export type ApplePayPageMessage =
  | { type: typeof APPLE_PAY_MESSAGE.received }
  | { type: typeof APPLE_PAY_MESSAGE.result; ok: true }
  | { type: typeof APPLE_PAY_MESSAGE.result; ok: false; message: string };

const WINDOW_STEPS: readonly ApplePayWindowStep[] = [
  'ready',
  'unavailable',
  'sdk_failed',
  'cancelled',
  'not_authorized',
];

/** A message from the Apple Pay window, or undefined if it is not one. */
export function parseApplePayWindowMessage(
  data: unknown
): ApplePayWindowMessage | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const message = data as { type?: unknown; token?: unknown; step?: unknown };
  if (message.type === APPLE_PAY_MESSAGE.token) {
    return typeof message.token === 'string' && message.token
      ? { type: APPLE_PAY_MESSAGE.token, token: message.token }
      : undefined;
  }
  if (message.type === APPLE_PAY_MESSAGE.status) {
    const step = WINDOW_STEPS.find((s) => s === message.step);
    return step ? { type: APPLE_PAY_MESSAGE.status, step } : undefined;
  }
  return undefined;
}

/** A message from the class page, or undefined if it is not one. */
export function parseApplePayPageMessage(
  data: unknown
): ApplePayPageMessage | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const message = data as { type?: unknown; ok?: unknown; message?: unknown };
  if (message.type === APPLE_PAY_MESSAGE.received) {
    return { type: APPLE_PAY_MESSAGE.received };
  }
  if (message.type === APPLE_PAY_MESSAGE.result) {
    if (message.ok === true) return { type: APPLE_PAY_MESSAGE.result, ok: true };
    if (message.ok === false) {
      return {
        type: APPLE_PAY_MESSAGE.result,
        ok: false,
        message:
          typeof message.message === 'string' && message.message
            ? message.message
            : 'Your registration did not go through.',
      };
    }
  }
  return undefined;
}

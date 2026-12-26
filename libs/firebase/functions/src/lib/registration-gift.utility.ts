/**
 * The printable card for a class seat given as a gift.
 *
 * The buyer's confirmation email links to `/gift-seat#<registration id>.<secret>`
 * on the admin app (public, no sign-in). As with the gift card link, the token
 * is in the URL's `#fragment`, which browsers never send to a server. The card
 * shows names, a note and the class, but no code, so the secret is stored as
 * it is on the registration.
 */
import { randomBytes, timingSafeEqual } from 'crypto';

/** The admin app page that draws the card. */
export const GIFT_SEAT_PRINT_PATH = '/gift-seat';

export function makeGiftSeatPrintToken(): string {
  return randomBytes(24).toString('base64url');
}

/**
 * The link for the buyer's email. The admin app is the first `https://` origin
 * in `ALLOWED_ORIGINS`, the rule the agreement and gift card links use.
 */
export function giftSeatPrintUrl(
  allowedOrigins: string,
  registrationId: string,
  printToken: string | undefined
): string | undefined {
  const origin = allowedOrigins
    .split(',')
    .map((o) => o.trim())
    .find((o) => o.startsWith('https://'));
  if (!origin || !printToken) return undefined;
  return `${origin}${GIFT_SEAT_PRINT_PATH}#${registrationId}.${printToken}`;
}

/** The registration id and secret in a link, or undefined when malformed. */
export function parseGiftSeatToken(
  token: unknown
): { registrationId: string; printToken: string } | undefined {
  if (typeof token !== 'string') return undefined;
  const match = /^([A-Za-z0-9_-]{1,128})\.([A-Za-z0-9_-]{16,128})$/.exec(token.trim());
  return match ? { registrationId: match[1], printToken: match[2] } : undefined;
}

/** Whether the link's secret is this registration's, in constant time. */
export function giftSeatTokenMatches(given: string, stored: string | undefined): boolean {
  if (!stored) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(stored);
  return a.length === b.length && timingSafeEqual(a, b);
}

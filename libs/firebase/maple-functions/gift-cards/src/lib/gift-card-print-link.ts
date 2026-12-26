/**
 * The printable gift certificate link (#371).
 *
 * A buyer who chose "Me, so I can print it" gets a link in the gift card
 * email to a page that draws their card on the certificate Katie prints in
 * the shop, ready to print or save as a PDF from the browser.
 *
 * The link is a secret, because the page shows the card's code and a code
 * spends like cash:
 *
 * - The token is the card id plus 192 random bits. Only a SHA-256 hash of the
 *   random part is stored, on the card's `giftCardPurchases` record, so a
 *   read of the database cannot rebuild a working link.
 * - The token travels in the URL's `#fragment`, which a browser never sends
 *   to any server: not to the admin app's host, not in a `Referer`. The page
 *   reads it in the browser and posts it to `giftCards/getPrintableGiftCard`
 *   in the request body, which nothing logs.
 * - The code is read from Square on each open and is never stored or logged.
 *   Each open is logged with the card id only.
 * - Every way a link can be wrong gets the same answer, so the route cannot be
 *   used to learn which card ids exist.
 *
 * Anyone with the link can see the code, exactly as anyone with the email can.
 */
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import {
  type FunctionContext,
  throwFailedPrecondition,
  throwInvalidArgument,
} from '@maple/firebase/functions';
import { ClassCategoryRepository, GiftCardPurchaseRepository } from '@maple/firebase/database';
import { Square, type SquareSecrets, type SquareStrings } from '@maple/firebase/square';
import {
  type GiftCardState,
  type GiftCertificateDesignId,
  redactGiftCertificateCodes,
} from '@maple/ts/domain';
import type {
  GetPrintableGiftCardRequest,
  GetPrintableGiftCardResponse,
} from '@maple/ts/firebase/api-types';

/** The admin app page that draws the certificate. Public: no sign-in. */
export const GIFT_CARD_PRINT_PATH = '/gift-card';

/** Purchased cards print on Katie's one design. */
const PURCHASED_CARD_DESIGN: GiftCertificateDesignId = 'stained-glass';

/** What every bad, unknown or mismatched link is told. */
export const PRINT_LINK_INVALID_MESSAGE =
  'This gift card link is not valid. Check that you copied the whole link from your email, or contact us.';

const SECRET_BYTES = 24;

/** The shape of a Square gift card id, and so of a doc id we will look up. */
const SQUARE_CARD_ID = /^[A-Za-z0-9:_-]{1,128}$/;

/** Square states a printed card can still be spent in. */
const PRINTABLE_STATES: ReadonlySet<GiftCardState> = new Set(['active']);

const CLOSED_MESSAGE =
  'This gift card has been refunded or turned off, so it can no longer be printed. Please contact us if that looks wrong.';

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

/**
 * A new print link for a card: the token for the email, and the hash to
 * store on the card's record. The token is `<card id, base64url>.<secret>`.
 */
export function makeGiftCardPrintToken(giftCardId: string): {
  token: string;
  hash: string;
} {
  const secret = randomBytes(SECRET_BYTES).toString('base64url');
  const id = Buffer.from(giftCardId, 'utf8').toString('base64url');
  return { token: `${id}.${secret}`, hash: hashSecret(secret) };
}

/** The card id and secret in a token, or undefined when it is malformed. */
export function parseGiftCardPrintToken(
  token: unknown
): { giftCardId: string; secret: string } | undefined {
  if (typeof token !== 'string' || token.length > 512) return undefined;
  const match = /^([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{16,})$/.exec(token.trim());
  if (!match) return undefined;
  const giftCardId = Buffer.from(match[1], 'base64url').toString('utf8');
  // Square card ids look like `gftc:…`. Anything else (a `/` above all, which
  // Firestore reads as a path) is a forged link, and gets the same answer.
  if (!SQUARE_CARD_ID.test(giftCardId)) return undefined;
  return { giftCardId, secret: match[2] };
}

/** Whether `secret` is the one whose hash was stored, in constant time. */
export function giftCardPrintSecretMatches(
  secret: string,
  storedHash: string | undefined
): boolean {
  if (!storedHash) return false;
  const given = Buffer.from(hashSecret(secret), 'hex');
  const stored = Buffer.from(storedHash, 'hex');
  return given.length === stored.length && timingSafeEqual(given, stored);
}

/**
 * The admin app's address: the first `https://` origin in `ALLOWED_ORIGINS`
 * (the same rule the agreement signing links use).
 */
export function adminAppUrl(allowedOrigins: string | undefined): string | undefined {
  const origins = (allowedOrigins ?? '')
    .split(',')
    .map((o) => (o.trim().endsWith('/') ? o.trim().slice(0, -1) : o.trim()))
    .filter(Boolean);
  return origins.find((o) => o.startsWith('https://')) ?? origins[0];
}

/** The full link for the email. The token goes after `#`, never in the path. */
export function giftCardPrintUrl(appUrl: string, token: string): string {
  return `${appUrl}${GIFT_CARD_PRINT_PATH}#${token}`;
}

/**
 * `giftCards/getPrintableGiftCard`: the card behind a print link, with its
 * code, for the printable certificate page. Public; the link is the key.
 */
export async function getPrintableGiftCard(
  data: GetPrintableGiftCardRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings
): Promise<GetPrintableGiftCardResponse> {
  const parsed = parseGiftCardPrintToken(data?.token);
  if (!parsed) throwInvalidArgument(PRINT_LINK_INVALID_MESSAGE);

  const record = await GiftCardPurchaseRepository.findByGiftCardId(parsed.giftCardId);
  if (!record || !giftCardPrintSecretMatches(parsed.secret, record.printLinkHash)) {
    console.warn(JSON.stringify({ event: 'gift_card_print_link_rejected' }));
    throwInvalidArgument(PRINT_LINK_INVALID_MESSAGE);
  }

  if (record.closure) {
    throwFailedPrecondition(CLOSED_MESSAGE);
  }

  let card: { code: string; state: GiftCardState } | undefined;
  try {
    card = await new Square(secrets, strings).giftCardsService.getGiftCardCodeAndState(
      record.giftCardId
    );
  } catch (error) {
    console.error(
      JSON.stringify({
        event: 'gift_card_print_link_failed',
        giftCardId: record.giftCardId,
        error: redactGiftCertificateCodes(
          error instanceof Error ? error.message : String(error)
        ),
      })
    );
    throw new Error('We could not load your gift card just now. Please try again.', {
      cause: error,
    });
  }
  if (!card) {
    console.error(
      JSON.stringify({ event: 'gift_card_print_link_no_card', giftCardId: record.giftCardId })
    );
    throwInvalidArgument(PRINT_LINK_INVALID_MESSAGE);
  }
  // Turned off in the Square Dashboard rather than the admin, so there is no
  // `closure` on the record: Square's state is the last word.
  if (!PRINTABLE_STATES.has(card.state)) {
    console.warn(
      JSON.stringify({
        event: 'gift_card_print_link_inactive',
        giftCardId: record.giftCardId,
        state: card.state,
      })
    );
    throwFailedPrecondition(CLOSED_MESSAGE);
  }

  console.log(
    JSON.stringify({ event: 'gift_card_print_link_opened', giftCardId: record.giftCardId })
  );

  return {
    design: PURCHASED_CARD_DESIGN,
    kind: record.kind,
    valueCents: record.valueCents,
    ...(record.className ? { className: record.className } : {}),
    ...(record.recipientName ? { recipientName: record.recipientName } : {}),
    ...(record.buyerName ? { fromName: record.buyerName } : {}),
    ...(record.message ? { message: record.message } : {}),
    ...(await classPicture(record.kind === 'class' ? record.classCategoryId : undefined)),
    code: card.code,
  };
}

/**
 * The class type's picture for a class voucher. Only decoration: without one
 * (or if it cannot be read) the voucher prints with the gift card's artwork.
 */
async function classPicture(
  classCategoryId: string | undefined
): Promise<Pick<GetPrintableGiftCardResponse, 'imageUrl' | 'imageAlt'>> {
  if (!classCategoryId) return {};
  try {
    const image = (await ClassCategoryRepository.findById(classCategoryId))?.galleryImages?.[0];
    return image?.url ? { imageUrl: image.url, imageAlt: image.alt } : {};
  } catch (error) {
    console.error('[getPrintableGiftCard] could not read the class type picture', error);
    return {};
  }
}

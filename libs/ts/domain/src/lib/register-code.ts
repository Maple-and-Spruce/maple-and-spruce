/**
 * Register codes (#381): the three characters on a product's sticker, typed
 * at the register to ring it up.
 *
 * A code is the artist's letter followed by two characters, e.g. `L7K` for
 * one of Elle's pieces. It is stored as the variant's SKU, so it is the SKU
 * in Square too, and Square's register search finds the item by it.
 *
 * The alphabet leaves out O, 0, I and 1, which look alike on a small sticker
 * and are easy to mistype. Codes are case-insensitive: they are stored in
 * upper case and compared in upper case.
 */

/** The 32 characters a code can use: 2-9 and A-Z without I and O. */
export const REGISTER_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/** Letters an artist can be given: the alphabet's letters (no I, no O). */
export const ARTIST_CODE_LETTERS = REGISTER_CODE_ALPHABET.replace(/\d/g, '');

/** How many codes one artist letter can hand out. */
export const CODES_PER_LETTER =
  REGISTER_CODE_ALPHABET.length * REGISTER_CODE_ALPHABET.length;

const CODE_PATTERN = new RegExp(
  `^[${ARTIST_CODE_LETTERS}][${REGISTER_CODE_ALPHABET}]{2}$`
);

/** Upper-cases and trims, so `l7k ` and `L7K` are the same code. */
export function normalizeRegisterCode(value: string): string {
  return value.trim().toUpperCase();
}

/** True when `value` is a well-formed register code, in any case. */
export function isRegisterCode(value: string | undefined): boolean {
  return value !== undefined && CODE_PATTERN.test(normalizeRegisterCode(value));
}

/** True when `letter` can be an artist's code letter, in any case. */
export function isArtistCodeLetter(letter: string | undefined): boolean {
  if (letter === undefined) return false;
  const normalized = normalizeRegisterCode(letter);
  return normalized.length === 1 && ARTIST_CODE_LETTERS.includes(normalized);
}

/**
 * True when a variant's SKU is one we may replace with a register code:
 * empty, or the opaque `prd_…` SKU the portal used to generate. A SKU typed
 * by hand, or a register code already, is left alone.
 */
export function needsRegisterCode(sku: string | undefined): boolean {
  const trimmed = (sku ?? '').trim();
  return trimmed === '' || trimmed.startsWith('prd_');
}

/**
 * The SKUs in `skus`, normalized, for a fast case-insensitive "is it taken"
 * check. Blank SKUs are dropped.
 */
export function takenCodeSet(skus: Iterable<string | undefined>): Set<string> {
  const out = new Set<string>();
  for (const sku of skus) {
    if (sku && sku.trim()) out.add(normalizeRegisterCode(sku));
  }
  return out;
}

/**
 * A new code for an artist's letter that is not in `taken`. The new code is
 * added to `taken`, so repeated calls with the same set never collide.
 *
 * The two characters are picked at random, so the stickers on one shelf do
 * not run in an obvious sequence that invites typing the neighbour's code.
 * `random` is injectable for tests.
 *
 * @throws when every code for the letter is taken.
 */
export function generateRegisterCode(
  letter: string,
  taken: Set<string>,
  random: () => number = Math.random
): string {
  const prefix = normalizeRegisterCode(letter);
  if (!isArtistCodeLetter(prefix)) {
    throw new Error(`"${letter}" cannot be an artist's code letter.`);
  }

  const n = REGISTER_CODE_ALPHABET.length;
  const start = Math.floor(random() * CODES_PER_LETTER) % CODES_PER_LETTER;
  // Walk from a random start so a near-full letter still finds the gaps.
  for (let step = 0; step < CODES_PER_LETTER; step++) {
    const i = (start + step) % CODES_PER_LETTER;
    const code =
      prefix + REGISTER_CODE_ALPHABET[Math.floor(i / n)] + REGISTER_CODE_ALPHABET[i % n];
    if (!taken.has(code)) {
      taken.add(code);
      return code;
    }
  }
  throw new Error(`Every register code for the letter ${prefix} is in use.`);
}

/**
 * Gives every variant that `needsRegisterCode` a new code, leaving the rest
 * as they are. Returns the variants unchanged when the artist has no letter.
 */
export function assignRegisterCodes<V extends { sku: string }>(
  variants: V[],
  letter: string | undefined,
  taken: Set<string>,
  random: () => number = Math.random
): V[] {
  if (!letter || !isArtistCodeLetter(letter)) return variants;
  return variants.map((v) =>
    needsRegisterCode(v.sku)
      ? { ...v, sku: generateRegisterCode(letter, taken, random) }
      : v
  );
}

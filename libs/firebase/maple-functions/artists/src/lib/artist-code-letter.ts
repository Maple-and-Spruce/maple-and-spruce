/**
 * The artist's register letter (#381): the first character of every register
 * code on their stickers.
 *
 * Two rules keep printed stickers meaningful:
 * - a letter belongs to one artist, so a code names one maker;
 * - once any of the artist's products carries a code, the letter is fixed,
 *   because the stickers already on the shelf would stop matching.
 */
import { ArtistRepository, ProductRepository } from '@maple/firebase/database';
import { throwInvalidArgument } from '@maple/firebase/functions';
import { isRegisterCode, normalizeRegisterCode } from '@maple/ts/domain';

/** Stored form of a letter: upper case, or undefined for none. */
export function normalizeCodeLetter(letter: string | undefined): string | undefined {
  if (letter === undefined) return undefined;
  const normalized = normalizeRegisterCode(letter);
  return normalized === '' ? undefined : normalized;
}

/**
 * Refuses a letter another artist already has, or a change to a letter whose
 * codes are already in use. `artistId` is the artist being edited (absent on
 * create); `current` is their letter before the edit.
 */
export async function assertCodeLetterAllowed(
  letter: string | undefined,
  artistId?: string,
  current?: string,
): Promise<void> {
  const next = normalizeCodeLetter(letter);
  const before = normalizeCodeLetter(current);
  if (next === before) return;

  if (before && artistId) {
    const products = await ProductRepository.findByArtistId(artistId);
    const coded = products.some((p) =>
      p.variants.some(
        (v) => isRegisterCode(v.sku) && normalizeRegisterCode(v.sku).startsWith(before),
      ),
    );
    if (coded) {
      throwInvalidArgument(
        `The register letter ${before} is already on this artist's stickers, so it cannot change.`,
      );
    }
  }

  if (next) {
    const holder = await ArtistRepository.findByCodeLetter(next);
    if (holder && holder.id !== artistId) {
      throwInvalidArgument(`Another artist already has the register letter ${next}.`);
    }
  }
}

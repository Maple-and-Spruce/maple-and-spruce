/**
 * Register codes on the server (#381).
 *
 * A code is only safe to print if no other product answers to it at the
 * register, so the set of SKUs already in use is read from both places a SKU
 * can live: every product in Firestore, and every variation in Square (items
 * made in the Square dashboard never reach Firestore). Comparison ignores
 * case, because the register search does.
 */
import { ArtistRepository, ProductRepository } from '@maple/firebase/database';
import type { Square } from '@maple/firebase/square';
import { throwInvalidArgument } from '@maple/firebase/functions';
import {
  assignRegisterCodes,
  isRegisterCode,
  normalizeRegisterCode,
  needsRegisterCode,
  takenCodeSet,
} from '@maple/ts/domain';

export interface TakenSkuOptions {
  /** Read Square's catalog too. Leave out to stay off Square (drafts). */
  square?: Square;
  /** A product whose own SKUs do not count as taken (the one being edited). */
  excludeProductId?: string;
  /** Several such products (a batch being sold, each checked as it goes). */
  excludeProductIds?: Set<string>;
  /** Its Square item, whose variations likewise do not count. */
  excludeSquareItemId?: string;
}

interface WireVariation {
  itemVariationData?: { sku?: string | null } | null;
}

/** Every SKU in use, upper-cased. */
export async function loadTakenSkus(
  options: TakenSkuOptions = {},
): Promise<Set<string>> {
  const products = await ProductRepository.findAll();
  const skus: Array<string | undefined> = [];
  for (const p of products) {
    if (p.id === options.excludeProductId || options.excludeProductIds?.has(p.id)) continue;
    for (const v of p.variants) skus.push(v.sku);
  }

  if (options.square) {
    const items = await options.square.catalogService.listItems();
    for (const item of items) {
      if (options.excludeSquareItemId && item.id === options.excludeSquareItemId) {
        continue;
      }
      const variations = (item.type === 'ITEM'
        ? (item.itemData?.variations ?? [])
        : []) as WireVariation[];
      for (const v of variations) {
        skus.push(v.itemVariationData?.sku ?? undefined);
      }
    }
  }

  return takenCodeSet(skus);
}

/**
 * Refuses SKUs typed by hand that another product already answers to, or
 * that repeat within the product itself. Empty and `prd_…` SKUs are skipped:
 * they are replaced, not kept.
 */
export function assertSkusFree(skus: Array<string | undefined>, taken: Set<string>): void {
  const seen = new Set<string>();
  const clashes: string[] = [];
  for (const raw of skus) {
    if (needsRegisterCode(raw)) continue;
    const sku = normalizeRegisterCode(raw as string);
    if (taken.has(sku) || seen.has(sku)) clashes.push(sku);
    seen.add(sku);
  }
  if (clashes.length > 0) {
    throwInvalidArgument(
      `Already in use on another item: ${[...new Set(clashes)].join(', ')}. ` +
        'Each register code has to be unique.',
    );
  }
}

/**
 * A SKU as it is stored: a register code in upper case, anything else trimmed.
 */
export function tidySku(sku: string): string {
  return isRegisterCode(sku) ? normalizeRegisterCode(sku) : sku.trim();
}

/**
 * True when an edit gives any variant a SKU it did not have before, ignoring
 * case: only then is it worth reading every SKU in use to check it.
 */
export function changesAnySku(
  incoming: Array<{ label: string; sku?: string }>,
  existing: Array<{ label: string; sku: string }>,
): boolean {
  return incoming.some((v) => {
    if (v.sku === undefined || needsRegisterCode(v.sku)) return false;
    const before = existing.find((e) => e.label === v.label)?.sku ?? '';
    return normalizeRegisterCode(v.sku) !== normalizeRegisterCode(before);
  });
}

/**
 * Tidies hand-typed SKUs and gives every variant that needs one a code
 * from its artist's letter. Variants are returned unchanged when the artist
 * has no letter yet. `taken` gains the new codes.
 */
export async function codeVariantsForArtist<V extends { sku: string }>(
  variants: V[],
  artistId: string,
  taken: Set<string>,
): Promise<V[]> {
  const upper = variants.map((v) =>
    needsRegisterCode(v.sku) ? v : { ...v, sku: tidySku(v.sku) },
  );
  if (!artistId) return upper;
  const artist = await ArtistRepository.findById(artistId);
  return assignRegisterCodes(upper, artist?.codeLetter, taken);
}

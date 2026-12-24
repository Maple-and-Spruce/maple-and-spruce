/**
 * Matching identification crops from a shop walkthrough to products.
 *
 * A walkthrough photographs the shelves, marks every piece on the photos, and
 * imports one product per kind of piece, keyed `<folder>/<item_id>`
 * (`Product.importKey`). Cropping each piece out of its photo gives a file
 * named `<folder>__<item_id>.jpg`, which names the product it belongs to.
 * Products split from an imported one keep its key, so one crop can serve
 * several products.
 */
import type { Product } from './product';

/** A crop's file name read as the import key it is for, or undefined if it is not one. */
export function importKeyFromCropName(fileName: string): string | undefined {
  const base = fileName.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  const parts = base.split('__');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return undefined;
  return `${parts[0]}/${parts[1]}`;
}

export interface WalkthroughPhotoMatch {
  fileName: string;
  product: Product;
  /**
   * Already has an identification photo or a Square image, which the crop
   * would replace (and a Square image may be a good one Etsy still uses).
   */
  hasPhoto: boolean;
}

export interface WalkthroughPhotoMatches {
  matches: WalkthroughPhotoMatch[];
  /** Files that name no product: not a crop, or its product was deleted. */
  unmatched: string[];
}

/** Every product each crop belongs to, in file order. */
export function matchWalkthroughPhotos(
  fileNames: string[],
  products: Product[],
): WalkthroughPhotoMatches {
  const byKey = new Map<string, Product[]>();
  for (const p of products) {
    if (!p.importKey) continue;
    const list = byKey.get(p.importKey) ?? [];
    list.push(p);
    byKey.set(p.importKey, list);
  }

  const matches: WalkthroughPhotoMatch[] = [];
  const unmatched: string[] = [];
  for (const fileName of fileNames) {
    const key = importKeyFromCropName(fileName);
    const found = key ? byKey.get(key) : undefined;
    if (!found) {
      unmatched.push(fileName);
      continue;
    }
    for (const product of found) {
      matches.push({
        fileName,
        product,
        hasPhoto: !!product.identificationPhoto || !!product.squareCache?.imageUrl,
      });
    }
  }
  return { matches, unmatched };
}

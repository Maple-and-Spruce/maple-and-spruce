/**
 * Assign Register Codes (#381)
 *
 * Gives a register code to every variant already in Square that has none
 * (an empty or `prd_…` SKU), from its artist's letter. This is how the stock
 * entered before codes existed gets its stickers. New products are coded as
 * they go on sale, by createProduct and makeProductSellable.
 *
 * Each product is written to Square first (the variation SKU is what the
 * register searches), then to Firestore. A product Square refuses is reported
 * and skipped; the rest carry on.
 *
 * Services rung up at the register (`kind: 'service'`) are left alone.
 *
 * `dryRun` reads Firestore only and says how many would be coded, so the
 * button can ask before it writes.
 *
 * Admin and clerk, on the productCatalog router.
 */
import type { FunctionContext } from '@maple/firebase/functions';
import { ArtistRepository, ProductRepository } from '@maple/firebase/database';
import {
  Square,
  type SquareSecrets,
  type SquareStrings,
} from '@maple/firebase/square';
import {
  generateRegisterCode,
  isArtistCodeLetter,
  isInSquare,
  isShopStock,
  needsRegisterCode,
  type Product,
} from '@maple/ts/domain';
import type {
  AssignRegisterCodesRequest,
  AssignRegisterCodesResponse,
} from '@maple/ts/firebase/api-types';
import { loadTakenSkus } from './register-codes';

/** Variants that are in Square and still need a code. */
function uncoded(product: Product) {
  return product.variants.filter(
    (v) => v.squareVariationId && needsRegisterCode(v.sku),
  );
}

export async function assignRegisterCodesToProducts(
  data: AssignRegisterCodesRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings,
): Promise<AssignRegisterCodesResponse> {
  const dryRun = data.dryRun === true;

  const [products, artists] = await Promise.all([
    ProductRepository.findAll(),
    ArtistRepository.findAll(),
  ]);
  const artistById = new Map(artists.map((a) => [a.id, a]));

  // A service rung up at the register (a lesson) gets no sticker, so no code.
  const candidates = products.filter(
    (p) =>
      p.status !== 'discontinued' &&
      isShopStock(p) &&
      isInSquare(p) &&
      uncoded(p).length > 0,
  );

  const ready: Array<{ product: Product; letter: string }> = [];
  const waiting = new Map<string, number>();
  for (const product of candidates) {
    const letter = artistById.get(product.artistId)?.codeLetter;
    if (letter && isArtistCodeLetter(letter)) {
      ready.push({ product, letter });
    } else {
      waiting.set(product.artistId, (waiting.get(product.artistId) ?? 0) + 1);
    }
  }

  const needsLetter = [...waiting.entries()].map(([artistId, productCount]) => ({
    artistId,
    artistName: artistById.get(artistId)?.name ?? 'No artist',
    productCount,
  }));

  if (dryRun) {
    return {
      dryRun,
      assigned: ready.map(({ product }) => ({
        productId: product.id,
        name: product.squareCache.name,
        codes: [],
        variantCount: uncoded(product).length,
      })),
      needsLetter,
      failed: [],
    };
  }

  const response: AssignRegisterCodesResponse = {
    dryRun,
    assigned: [],
    needsLetter,
    failed: [],
  };
  if (ready.length === 0) return response;

  const square = new Square(secrets, strings);
  const taken = await loadTakenSkus({ square });

  // One at a time: each Square update re-reads the item's version, and a
  // burst of batch upserts gains nothing for a few hundred products.
  for (const { product, letter } of ready) {
    const coded = product.variants.map((v) =>
      v.squareVariationId && needsRegisterCode(v.sku)
        ? { ...v, sku: generateRegisterCode(letter, taken) }
        : v,
    );
    const changed = coded.filter((v, i) => v.sku !== product.variants[i].sku);

    try {
      await square.catalogService.updateItem({
        squareItemId: product.squareItemId,
        variations: changed.map((v) => ({
          squareVariationId: v.squareVariationId as string,
          sku: v.sku,
        })),
      });
      await ProductRepository.updateVariants(product.id, coded);
      response.assigned.push({
        productId: product.id,
        name: product.squareCache.name,
        codes: changed.map((v) => v.sku),
        variantCount: changed.length,
      });
    } catch (error) {
      response.failed.push({
        productId: product.id,
        name: product.squareCache.name,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return response;
}

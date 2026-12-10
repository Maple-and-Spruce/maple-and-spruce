/**
 * Make Product Sellable (#380)
 *
 * Puts a draft in Square so it can be rung up at the register:
 * 1. Check the draft is complete (getSellableGaps)
 * 2. Give each variant a register code from its artist's letter (#381)
 * 3. Create the Square catalog item with every variant
 * 4. Set each variant's stock in Square
 * 5. Record the Square IDs on the product and make it active
 * 6. Give the Square item the identification photo, if there is one
 *
 * A draft that is already in Square (drafts made before #380 were created in
 * Square on save) only has its status set to active.
 *
 * Admin and clerk, on the productCatalog router.
 */
import {
  type FunctionContext,
  throwInvalidArgument,
  throwNotFound,
} from '@maple/firebase/functions';
import { ArtistRepository, ProductRepository } from '@maple/firebase/database';
import {
  Square,
  type SquareSecrets,
  type SquareStrings,
} from '@maple/firebase/square';
import { getSellableGaps, isInSquare, type Product } from '@maple/ts/domain';
import {
  assertSkusFree,
  codeVariantsForArtist,
  loadTakenSkus,
} from './register-codes';
import { sendIdentificationPhotoToSquare } from './product-photos';
import type {
  MakeProductSellableRequest,
  MakeProductSellableResponse,
} from '@maple/ts/firebase/api-types';

export async function makeProductSellable(
  data: MakeProductSellableRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings,
): Promise<MakeProductSellableResponse> {
  if (!data.id) throwInvalidArgument('Product ID is required');

  const existing = await ProductRepository.findById(data.id);
  if (!existing) throwNotFound('Product', data.id);

  if (existing.status !== 'draft') {
    throwInvalidArgument(`Only a draft can be made sellable; this one is ${existing.status}.`);
  }

  const artist = existing.artistId
    ? await ArtistRepository.findById(existing.artistId)
    : undefined;
  const gaps = getSellableGaps(existing, artist);
  if (gaps.length > 0) {
    throwInvalidArgument(
      `Not ready to sell yet. Missing: ${gaps.map((g) => g.label).join(', ')}.`,
    );
  }

  if (isInSquare(existing)) {
    const product = await ProductRepository.update({ id: existing.id, status: 'active' });
    return { product };
  }

  const square = new Square(secrets, strings);

  // Codes are checked and handed out against every SKU in Firestore and
  // Square, before anything is written, so a clash stops the sale cleanly.
  const taken = await loadTakenSkus({ square, excludeProductId: existing.id });
  const product = await putDraftInSquare(existing, square, taken);

  return { product };
}

/**
 * Creates a complete draft's Square item, with codes and stock, and makes it
 * active. `taken` holds every SKU in use except this draft's own; it gains
 * the draft's codes, so a caller selling several drafts passes one set.
 */
export async function putDraftInSquare(
  existing: Product,
  square: Square,
  taken: Set<string>,
): Promise<Product> {
  assertSkusFree(existing.variants.map((v) => v.sku), taken);
  const variants = await codeVariantsForArtist(existing.variants, existing.artistId, taken);
  for (const v of variants) {
    if (v.sku && !v.sku.startsWith('prd_')) taken.add(v.sku.toUpperCase());
  }

  const catalogResult = await square.catalogService.createItem({
    name: existing.squareCache.name,
    description: existing.squareCache.description,
    variants: variants.map((v) => ({
      label: v.label,
      priceCents: v.priceCents,
      sku: v.sku || undefined,
      variantId: v.id,
    })),
  });

  const inventoryEntries = variants
    .map((v) => ({
      squareVariationId:
        catalogResult.variations.find((r) => r.variantId === v.id)
          ?.squareVariationId ?? '',
      locationId: square.locationId,
      quantity: v.quantity,
    }))
    .filter((e) => e.quantity > 0 && e.squareVariationId);

  if (inventoryEntries.length > 0) {
    await square.inventoryService.setQuantities(inventoryEntries);
  }

  const sold = await ProductRepository.markInSquare(existing.id, {
    squareItemId: catalogResult.squareItemId,
    squareCatalogVersion: catalogResult.squareCatalogVersion,
    squareLocationId: square.locationId,
    variations: catalogResult.variations,
    squareVariationId: catalogResult.squareVariationId,
    sku: catalogResult.sku,
  });

  return sendIdentificationPhotoToSquare(sold, square);
}

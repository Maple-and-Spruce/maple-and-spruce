/**
 * Make Product Sellable (#380)
 *
 * Puts a draft in Square so it can be rung up at the register:
 * 1. Check the draft is complete (getSellableGaps)
 * 2. Create the Square catalog item with every variant
 * 3. Set each variant's stock in Square
 * 4. Record the Square IDs on the product and make it active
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
import { ProductRepository } from '@maple/firebase/database';
import {
  Square,
  type SquareSecrets,
  type SquareStrings,
} from '@maple/firebase/square';
import { getSellableGaps, isInSquare } from '@maple/ts/domain';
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

  const gaps = getSellableGaps(existing);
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

  const catalogResult = await square.catalogService.createItem({
    name: existing.squareCache.name,
    description: existing.squareCache.description,
    variants: existing.variants.map((v) => ({
      label: v.label,
      priceCents: v.priceCents,
      sku: v.sku || undefined,
      variantId: v.id,
    })),
  });

  const inventoryEntries = existing.variants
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

  const product = await ProductRepository.markInSquare(existing.id, {
    squareItemId: catalogResult.squareItemId,
    squareCatalogVersion: catalogResult.squareCatalogVersion,
    squareLocationId: square.locationId,
    variations: catalogResult.variations,
    squareVariationId: catalogResult.squareVariationId,
    sku: catalogResult.sku,
  });

  return { product };
}

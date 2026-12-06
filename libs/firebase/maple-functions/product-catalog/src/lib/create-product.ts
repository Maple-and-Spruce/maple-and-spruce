/**
 * Create Product Cloud Function
 *
 * Creates a new product by:
 * 1. Validating input
 * 2. Giving each variant a register code from its artist's letter (#381)
 * 3. Creating catalog item in Square (with one or more variations)
 * 4. Setting initial inventory quantities in Square
 * 5. Creating linking record in Firestore
 *
 * A draft skips Square: it is stored in Firestore only, so it cannot be rung
 * up until `makeSellable` creates its Square item (#380).
 *
 * Admin and clerk, on the productCatalog router.
 */
import { type FunctionContext } from '@maple/firebase/functions';
import { ProductRepository } from '@maple/firebase/database';
import {
  Square,
  type SquareSecrets,
  type SquareStrings,
} from '@maple/firebase/square';
import { productValidation } from '@maple/ts/validation';
import { resolveVariants } from '@maple/ts/domain';
import {
  assertSkusFree,
  codeVariantsForArtist,
  loadTakenSkus,
  tidySku,
} from './register-codes';
import type {
  CreateProductRequest,
  CreateProductResponse,
} from '@maple/ts/firebase/api-types';

export async function createProduct(
  data: CreateProductRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings,
): Promise<CreateProductResponse> {
  console.log('createProduct called with:', {
    name: data.name,
    priceCents: data.priceCents,
    quantity: data.quantity,
    variantCount: data.variants?.length,
  });

  // Validate input
  const validationResult = productValidation(data);
  if (!validationResult.isValid()) {
    const errors = validationResult.getErrors();
    const errorMessages = Object.entries(errors)
      .map(([field, msgs]) => `${field}: ${msgs.join(', ')}`)
      .join('; ');
    throw new Error(`Validation failed: ${errorMessages}`);
  }

  if (data.status === 'draft') {
    // A draft keeps any SKU typed for it, checked against Firestore only (a
    // draft stays off Square); it gets its code when it is made sellable.
    const typed = resolveVariants(data).map((v) => v.sku);
    if (typed.some((sku) => sku && sku.trim())) {
      assertSkusFree(typed, await loadTakenSkus());
    }
    const product = await ProductRepository.create(
      data.variants
        ? { ...data, variants: data.variants.map((v) => ({ ...v, sku: v.sku && tidySku(v.sku) })) }
        : data,
      null,
    );
    return { product };
  }

  console.log('Validation passed, initializing Square client...');

  // Initialize Square client
  const square = new Square(secrets, strings);

  console.log('Square client initialized, creating catalog item...');

  // Resolve variants from input (handles both single and multi-variant), and
  // give each a register code from the artist's letter.
  const taken = await loadTakenSkus({ square });
  const typed = resolveVariants(data).map((v) => ({ ...v, sku: v.sku ?? '' }));
  assertSkusFree(typed.map((v) => v.sku), taken);
  const resolvedVariants = await codeVariantsForArtist(typed, data.artistId, taken);

  // 1. Create catalog item in Square with all variations
  const catalogResult = await square.catalogService.createItem({
    name: data.name,
    description: data.description,
    variants: resolvedVariants.map((v) => ({
      label: v.label,
      priceCents: v.priceCents,
      sku: v.sku || undefined,
    })),
  });

  console.log('Square catalog item created:', catalogResult);

  // 2. Set initial inventory quantities for each variation
  const inventoryEntries = resolvedVariants
    .map((v, i) => ({
      squareVariationId: catalogResult.variations[i]?.squareVariationId ?? '',
      locationId: square.locationId,
      quantity: v.quantity,
    }))
    .filter((e) => e.quantity > 0 && e.squareVariationId);

  if (inventoryEntries.length > 0) {
    await square.inventoryService.setQuantities(inventoryEntries);
  }

  // 3. Create Firestore record with Square IDs
  const product = await ProductRepository.create(data, {
    squareItemId: catalogResult.squareItemId,
    squareCatalogVersion: catalogResult.squareCatalogVersion,
    squareLocationId: square.locationId,
    variations: catalogResult.variations,
    // Legacy fields for backward compatibility
    squareVariationId: catalogResult.squareVariationId,
    sku: catalogResult.sku,
  });

  return { product };
}

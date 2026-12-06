/**
 * Update Product Cloud Function
 *
 * Updates an existing product (admin and clerk, on the productCatalog router).
 *
 * For Firestore-owned fields (artistId, status, customCommissionRate):
 * - Updates happen directly in Firestore
 *
 * For Square-owned fields (name, description):
 * - Updates Square Catalog API first, then updates Firestore cache
 *
 * For variant price/quantity changes:
 * - Updates Square Catalog API (prices) and Inventory API (quantities)
 * - Then updates Firestore variants
 *
 * Supports both multi-variant (data.variants[]) and legacy single-variant
 * (data.priceCents / data.quantity) update paths.
 *
 * A draft with no Square item keeps its listing data in Firestore only, so
 * its edits skip Square. It becomes `active` only through `makeSellable`,
 * which creates the Square item (#380).
 */
import {
  type FunctionContext,
  throwInvalidArgument,
  throwNotFound,
  throwValidationError,
} from '@maple/firebase/functions';
import { ProductRepository } from '@maple/firebase/database';
import {
  Square,
  type SquareSecrets,
  type SquareStrings,
} from '@maple/firebase/square';
import type { UpdateCatalogVariationInput } from '@maple/firebase/square';
import {
  generateVariantId,
  isInSquare,
  type Product,
  type ProductVariant,
} from '@maple/ts/domain';
import { productValidation } from '@maple/ts/validation';
import {
  assertSkusFree,
  changesAnySku,
  loadTakenSkus,
  tidySku,
} from './register-codes';
import type {
  UpdateProductRequest,
  UpdateProductResponse,
} from '@maple/ts/firebase/api-types';

export async function updateProduct(
  data: UpdateProductRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings,
): Promise<UpdateProductResponse> {
  const existing = await ProductRepository.findById(data.id);
  if (!existing) {
    throwNotFound('Product', data.id);
  }

  // Validation must run before any Square writes -- invalid data must
  // never reach Square and fail halfway through.
  const fields = Object.keys(data).filter((key) => key !== 'id');
  if (fields.length > 0) {
    const result = productValidation({ ...existing, ...data }, fields);
    if (result.hasErrors()) {
      throwValidationError(result.getErrors());
    }
  }

  // A SKU typed by hand is a register code someone will print: it must not
  // answer for another item at the register (#381). Checked only when a SKU
  // actually changes, since it means reading every SKU in use.
  if (data.variants && changesAnySku(data.variants, existing.variants)) {
    const taken = await loadTakenSkus(
      isInSquare(existing)
        ? {
            square: new Square(secrets, strings),
            excludeProductId: existing.id,
            excludeSquareItemId: existing.squareItemId,
          }
        : { excludeProductId: existing.id },
    );
    assertSkusFree(
      data.variants.map(
        (v) => v.sku ?? existing.variants.find((ev) => ev.label === v.label)?.sku,
      ),
      taken,
    );
  }
  if (data.variants) {
    data = {
      ...data,
      variants: data.variants.map((v) =>
        v.sku === undefined ? v : { ...v, sku: tidySku(v.sku) },
      ),
    };
  }

  // Determine what kind of updates we have
  // Only a draft lives outside Square. Any other status without a Square item
  // is broken data, refused below as before.
  if (existing.status === 'draft' && !isInSquare(existing)) {
    return updateDraft(existing, data);
  }

  const hasItemLevelUpdates =
    data.name !== undefined || data.description !== undefined;

  // Multi-variant path: data.variants[] contains per-variant updates
  const hasVariantUpdates =
    data.variants !== undefined && data.variants.length > 0;

  // Legacy single-variant path
  const hasLegacyCatalogUpdate = data.priceCents !== undefined;
  const hasLegacyInventoryUpdate = data.quantity !== undefined;

  const needsSquare =
    hasItemLevelUpdates ||
    hasVariantUpdates ||
    hasLegacyCatalogUpdate ||
    hasLegacyInventoryUpdate;

  if (needsSquare) {
    if (!existing.squareItemId) {
      throw new Error(
        'Product missing Square IDs. Cannot update catalog fields.',
      );
    }

    const square = new Square(secrets, strings);

    const locationId = existing.squareLocationId ?? square.locationId;

    // --- Catalog update (item-level fields + per-variation prices) ---
    const hasCatalogUpdates =
      hasItemLevelUpdates || hasVariantUpdates || hasLegacyCatalogUpdate;

    if (hasCatalogUpdates) {
      // Build variation-level updates
      let variationUpdates: UpdateCatalogVariationInput[] | undefined;

      if (hasVariantUpdates) {
        // Map incoming variant data to existing variants by label match or index
        const mapped: UpdateCatalogVariationInput[] = [];
        for (const v of data.variants!) {
          const match = existing.variants.find((ev) => ev.label === v.label);
          if (match?.squareVariationId) {
            mapped.push({
              squareVariationId: match.squareVariationId,
              name: v.label,
              priceCents: v.priceCents,
              sku: v.sku,
            });
          }
        }
        variationUpdates = mapped.length > 0 ? mapped : undefined;
      } else if (hasLegacyCatalogUpdate && existing.squareVariationId) {
        variationUpdates = [
          {
            squareVariationId: existing.squareVariationId,
            priceCents: data.priceCents,
          },
        ];
      }

      const catalogResult = await square.catalogService.updateItem({
        squareItemId: existing.squareItemId,
        name: data.name,
        description: data.description,
        variations: variationUpdates,
      });

      // Update listing-level cache. The version is whatever Square just
      // wrote, so the record catches up even if it had fallen behind.
      await ProductRepository.updateSquareCache(
        data.id,
        {
          name: data.name ?? existing.squareCache.name,
          description: data.description ?? existing.squareCache.description,
        },
        catalogResult.squareCatalogVersion,
      );

      // Update variant prices in Firestore if variants were changed
      if (hasVariantUpdates) {
        const updatedVariants = existing.variants.map((ev) => {
          const incoming = data.variants!.find((v) => v.label === ev.label);
          if (!incoming) return ev;
          return {
            ...ev,
            priceCents: incoming.priceCents ?? ev.priceCents,
            sku: incoming.sku ?? ev.sku,
          };
        });
        await ProductRepository.updateVariants(data.id, updatedVariants);
      }
    }

    // --- Inventory updates ---
    if (hasVariantUpdates) {
      // Set quantities for each variant that has a quantity field
      const inventoryEntries = data
        .variants!.filter(
          (v) => v.quantity !== undefined && v.quantity !== null,
        )
        .map((v) => {
          const match = existing.variants.find((ev) => ev.label === v.label);
          return {
            squareVariationId: match?.squareVariationId ?? '',
            locationId,
            quantity: v.quantity,
          };
        })
        .filter((e) => e.squareVariationId);

      if (inventoryEntries.length > 0) {
        await square.inventoryService.setQuantities(inventoryEntries);

        // Update cached quantities per variant
        for (const entry of inventoryEntries) {
          await ProductRepository.updateCachedQuantity(
            data.id,
            entry.quantity,
            entry.squareVariationId,
          );
        }
      }
    } else if (hasLegacyInventoryUpdate) {
      if (!existing.squareVariationId) {
        throw new Error(
          'Product missing Square variation ID. Cannot update inventory.',
        );
      }

      await square.inventoryService.setQuantity({
        squareVariationId: existing.squareVariationId,
        locationId,
        quantity: data.quantity!,
      });

      await ProductRepository.updateCachedQuantity(data.id, data.quantity!);
    }
  }

  // Update Firestore-owned fields
  const product = await ProductRepository.update({
    id: data.id,
    artistId: data.artistId,
    categoryId: data.categoryId,
    customCommissionRate: data.customCommissionRate,
    status: data.status,
    kind: data.kind,
    etsyIntent: data.etsyIntent,
    listingMode: data.listingMode,
    countVerified: data.countVerified,
    materials: data.materials,
    dimensions: data.dimensions,
  });

  return { product };
}

/**
 * Edit a draft that is not in Square yet: everything is a Firestore write.
 */
async function updateDraft(
  existing: Product,
  data: UpdateProductRequest,
): Promise<UpdateProductResponse> {
  if (data.status === 'active') {
    throwInvalidArgument(
      'A draft goes on sale through Make sellable, which puts it in Square.',
    );
  }

  let variants: ProductVariant[] | undefined;
  if (data.variants !== undefined && data.variants.length > 0) {
    variants = data.variants.map((v) => {
      const match = existing.variants.find((ev) => ev.label === v.label);
      return {
        id: match?.id ?? generateVariantId(),
        label: v.label,
        sku: v.sku ?? match?.sku ?? '',
        priceCents: v.priceCents,
        quantity: v.quantity,
      };
    });
  } else if (data.priceCents !== undefined || data.quantity !== undefined) {
    variants = existing.variants.map((v, i) =>
      i === 0
        ? {
            ...v,
            priceCents: data.priceCents ?? v.priceCents,
            quantity: data.quantity ?? v.quantity,
          }
        : v,
    );
  }

  if (
    data.name !== undefined ||
    data.description !== undefined ||
    variants !== undefined
  ) {
    await ProductRepository.updateDraftListing(existing.id, {
      name: data.name,
      description: data.description,
      variants,
    });
  }

  const product = await ProductRepository.update({
    id: data.id,
    artistId: data.artistId,
    categoryId: data.categoryId,
    customCommissionRate: data.customCommissionRate,
    status: data.status,
    kind: data.kind,
    etsyIntent: data.etsyIntent,
    listingMode: data.listingMode,
    countVerified: data.countVerified,
    materials: data.materials,
    dimensions: data.dimensions,
  });

  return { product };
}

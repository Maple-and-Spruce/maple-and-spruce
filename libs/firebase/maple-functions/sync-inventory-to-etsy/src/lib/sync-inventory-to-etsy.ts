/**
 * Sync Inventory to Etsy
 *
 * Pushes a product's Firestore variant quantities to its linked Etsy listing.
 *
 * Two entry points share `pushInventoryToEtsy`:
 * - `syncProductInventoryToEtsy` (its own library): a `products/{id}` trigger
 *   that runs whenever a linked product's quantities change. This is the path
 *   that keeps Etsy in step with in-shop sales and admin edits.
 * - `syncInventoryToEtsy` (this library): an admin callable, kept as the
 *   by-hand way to re-push one product (dev, or after fixing a mismatch).
 *
 * Etsy's updateInventory is a FULL REPLACEMENT, so this always reads the
 * listing's current inventory, changes only quantities, and PUTs it all back.
 *
 * Sold out: a listing whose every offering would be 0 is taken off sale
 * (`state: 'inactive'`) instead of being PUT at quantity 0, which Etsy does not
 * reliably accept. A single sold-out variant of a listing that still has stock
 * elsewhere has its offering disabled. Restocking re-enables the offering; it
 * does not re-activate a listing, which stays a person's call (it may have
 * been deactivated by hand for another reason).
 *
 * Lives in the maple-sync codebase (Etsy API dependency).
 */
import { Functions, Role } from '@maple/firebase/functions';
import {
  FirestoreTokenStorage,
  ProductRepository,
} from '@maple/firebase/database';
import { EtsyClient } from '@maple/firebase/etsy';
import type {
  EtsyListingInventory,
  UpdateInventoryInput,
} from '@maple/firebase/etsy';
import type { Product, ProductVariant } from '@maple/ts/domain';

export const ETSY_SECRET_NAMES = ['ETSY_API_KEY', 'ETSY_SHARED_SECRET'] as const;
export const ETSY_STRING_NAMES = ['ETSY_REDIRECT_URI'] as const;

export type EtsySecrets = Record<(typeof ETSY_SECRET_NAMES)[number], string>;
export type EtsyStrings = Record<(typeof ETSY_STRING_NAMES)[number], string>;

/** Build an Etsy client from the function's secrets and strings. */
export function createEtsyClient(
  secrets: EtsySecrets,
  strings: EtsyStrings
): EtsyClient {
  return new EtsyClient({
    apiKey: secrets.ETSY_API_KEY,
    sharedSecret: secrets.ETSY_SHARED_SECRET,
    tokenStorage: FirestoreTokenStorage,
    redirectUri: strings.ETSY_REDIRECT_URI,
  });
}

export type EtsyInventoryPushResult =
  | { action: 'updated'; totalQuantity: number }
  | { action: 'deactivated' }
  | { action: 'unchanged' }
  | { action: 'skipped'; reason: string };

/**
 * The inventory payload that puts the product's quantities on the listing,
 * and how much stock it leaves for sale.
 *
 * Pure: `current` is the GET response, `cleaned` the same inventory with
 * server fields stripped (`InventoryService.stripServerFields`), which keeps
 * the non-deleted products in the same order. `cleaned` is modified in place.
 *
 * Matching an Etsy product to a variant: a single-variant product owns every
 * offering on the listing. Otherwise by the variant's `etsyProductId`, then by
 * SKU. An Etsy product no variant matches is left exactly as it is.
 */
export function applyProductQuantities(
  product: Pick<Product, 'variants'>,
  current: EtsyListingInventory,
  cleaned: UpdateInventoryInput
): { payload: UpdateInventoryInput; totalQuantity: number; changed: boolean } {
  const liveProducts = current.products.filter((p) => !p.is_deleted);
  let changed = false;

  cleaned.products.forEach((etsyProduct, i) => {
    const source = liveProducts[i];
    const variant = matchVariant(product.variants, source?.product_id, etsyProduct.sku);
    if (!variant) return;

    for (const offering of etsyProduct.offerings) {
      if (variant.quantity > 0) {
        if (offering.quantity !== variant.quantity || !offering.is_enabled) {
          changed = true;
        }
        offering.quantity = variant.quantity;
        offering.is_enabled = true;
      } else {
        // Leave the quantity Etsy already accepted; a disabled offering
        // cannot be bought whatever it says.
        if (offering.is_enabled) changed = true;
        offering.is_enabled = false;
      }
    }
  });

  const totalQuantity = cleaned.products
    .flatMap((p) => p.offerings)
    .filter((o) => o.is_enabled)
    .reduce((sum, o) => sum + o.quantity, 0);

  return { payload: cleaned, totalQuantity, changed };
}

function matchVariant(
  variants: ProductVariant[],
  etsyProductId: number | undefined,
  sku: string
): ProductVariant | undefined {
  if (variants.length === 1) return variants[0];
  if (etsyProductId !== undefined) {
    const byId = variants.find((v) => v.etsyProductId === etsyProductId);
    if (byId) return byId;
  }
  return sku ? variants.find((v) => v.sku === sku) : undefined;
}

/**
 * Push a linked product's quantities to its Etsy listing.
 *
 * Writes nothing to Etsy when the listing already shows these quantities, so
 * a repeat run (a trigger retry, an echo) is a no-op. On success it stamps
 * `etsyCache.syncedAt` (and `state` when it deactivated), a write that
 * changes no quantity and so does not re-fire the product trigger's push.
 */
export async function pushInventoryToEtsy(
  client: EtsyClient,
  product: Product
): Promise<EtsyInventoryPushResult> {
  if (!product.etsyListingId) {
    return { action: 'skipped', reason: 'not linked to an Etsy listing' };
  }
  const etsyListingId = Number(product.etsyListingId);

  const current = await client.inventory.getInventory(etsyListingId);
  const cleaned = client.inventory.stripServerFields(current);
  const { payload, totalQuantity, changed } = applyProductQuantities(
    product,
    current,
    cleaned
  );

  let result: EtsyInventoryPushResult;
  if (totalQuantity === 0) {
    const state = product.etsyCache?.state;
    if (state === 'inactive') {
      return { action: 'unchanged' };
    }
    if (state === 'draft') {
      return { action: 'skipped', reason: 'draft listing has no stock left' };
    }
    await client.listings.updateListing(etsyListingId, { state: 'inactive' });
    result = { action: 'deactivated' };
  } else if (!changed) {
    return { action: 'unchanged' };
  } else {
    await client.inventory.updateInventory(etsyListingId, payload);
    result = { action: 'updated', totalQuantity };
  }

  if (product.etsyCache) {
    await ProductRepository.updateEtsyCache(product.id, product.etsyListingId, {
      ...product.etsyCache,
      ...(result.action === 'deactivated' ? { state: 'inactive' as const } : {}),
      syncedAt: new Date(),
    });
  }

  return result;
}

interface SyncInventoryToEtsyRequest {
  productId: string;
}

interface SyncInventoryToEtsyResponse {
  success: boolean;
  error?: string;
  etsyListingId?: string;
  action?: EtsyInventoryPushResult['action'];
}

export const syncInventoryToEtsy = Functions.endpoint
  .usingSecrets(...ETSY_SECRET_NAMES)
  .usingStrings(...ETSY_STRING_NAMES)
  .requiringRole(Role.Admin)
  .handle<SyncInventoryToEtsyRequest, SyncInventoryToEtsyResponse>(
    async (data, _context, secrets, strings) => {
      const { productId } = data;

      if (!productId) {
        return { success: false, error: 'productId is required' };
      }

      const product = await ProductRepository.findById(productId);
      if (!product) {
        return { success: false, error: `Product ${productId} not found` };
      }

      if (!product.etsyListingId) {
        return {
          success: false,
          error: `Product ${productId} is not linked to an Etsy listing`,
        };
      }

      const result = await pushInventoryToEtsy(
        createEtsyClient(secrets, strings),
        product
      );

      if (result.action === 'skipped') {
        return {
          success: false,
          error: result.reason,
          etsyListingId: product.etsyListingId,
          action: result.action,
        };
      }

      return {
        success: true,
        etsyListingId: product.etsyListingId,
        action: result.action,
      };
    }
  );

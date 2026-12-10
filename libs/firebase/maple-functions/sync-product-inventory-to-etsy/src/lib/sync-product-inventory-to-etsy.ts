/**
 * Sync Product Inventory to Etsy (Firestore trigger)
 *
 * Fires on every `products/{productId}` write and, when a product linked to an
 * Etsy listing (`etsyListingId`) has a variant whose quantity changed, pushes
 * its quantities to the listing (`pushInventoryToEtsy`).
 *
 * This is what carries every quantity change to Etsy, whatever made it:
 * - an in-person sale: Square's `inventory.count.updated` webhook sets the
 *   variant's quantity (`handleInventoryUpdate`);
 * - an Etsy sale: `pollEtsyOrders` decrements it (the push then confirms the
 *   number Etsy already has, and changes nothing there);
 * - an admin edit of the count.
 *
 * Loop guard: only a change in some variant's `quantity` counts. The push's
 * own write back to the product (`etsyCache.syncedAt`) changes no quantity, so
 * it ends here. Nothing flows back from Etsy except through the order poll,
 * which only acts on new receipts.
 *
 * Lives in the maple-sync codebase (Etsy API dependency). Secrets are defined
 * in the trigger options, as the other maple-sync triggers do.
 */
import {
  onDocumentWritten,
  type Change,
  type DocumentSnapshot,
} from 'firebase-functions/v2/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import { ProductRepository } from '@maple/firebase/database';
import { reportSyncFailure } from '@maple/firebase/sync-alerts';
import {
  createEtsyClient,
  pushInventoryToEtsy,
  ETSY_SECRET_NAMES,
  ETSY_STRING_NAMES,
  type EtsySecrets,
  type EtsyStrings,
} from '@maple/firebase/maple-functions/sync-inventory-to-etsy';

const etsySecretParams = ETSY_SECRET_NAMES.map((name) => defineSecret(name));
const etsyStringParams = ETSY_STRING_NAMES.map((name) => defineString(name));

type DocData = Record<string, unknown> | undefined;

function quantitiesById(data: DocData): Map<string, number> {
  const variants = Array.isArray(data?.['variants'])
    ? (data['variants'] as Array<Record<string, unknown>>)
    : [];
  return new Map(
    variants.map((v) => [String(v['id']), Number(v['quantity'] ?? 0)])
  );
}

/**
 * Whether this write is one Etsy should hear about: the product (still) has an
 * Etsy listing and some variant's quantity differs from before. A new product
 * doc does not count: whatever linked it to Etsy set the listing's quantity.
 */
export function isEtsyQuantityChange(before: DocData, after: DocData): boolean {
  if (!before || !after) return false;
  if (!after['etsyListingId']) return false;

  const was = quantitiesById(before);
  const now = quantitiesById(after);
  for (const [id, quantity] of now) {
    if (was.get(id) !== quantity) return true;
  }
  return false;
}

export const syncProductInventoryToEtsy = onDocumentWritten(
  {
    document: 'products/{productId}',
    region: 'us-east4',
    secrets: etsySecretParams,
  },
  async (event) => {
    const change: Change<DocumentSnapshot> | undefined = event.data;
    const before = change?.before?.exists ? change.before.data() : undefined;
    const after = change?.after?.exists ? change.after.data() : undefined;

    if (!isEtsyQuantityChange(before, after)) {
      return;
    }

    const productId = event.params['productId'] as string;
    // Read fresh: by now a later write may have moved the quantity again.
    const product = await ProductRepository.findById(productId);
    if (!product?.etsyListingId) {
      return;
    }

    const secrets = Object.fromEntries(
      etsySecretParams.map((s) => [s.name, s.value()])
    ) as EtsySecrets;
    const strings = Object.fromEntries(
      etsyStringParams.map((s) => [s.name, s.value()])
    ) as EtsyStrings;

    try {
      const result = await pushInventoryToEtsy(
        createEtsyClient(secrets, strings),
        product
      );
      console.log('Etsy inventory sync', {
        productId,
        etsyListingId: product.etsyListingId,
        quantities: product.variants.map((v) => v.quantity),
        ...result,
      });
    } catch (error) {
      console.error('Etsy inventory sync error:', error);
      await reportSyncFailure({
        source: 'syncProductInventoryToEtsy',
        destination: 'Etsy',
        entityType: 'product stock',
        entityId: productId,
        entityLabel: product.squareCache?.name,
        error,
      });
    }
  }
);

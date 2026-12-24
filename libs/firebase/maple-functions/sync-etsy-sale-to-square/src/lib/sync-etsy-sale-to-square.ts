/**
 * Sync Etsy Sale to Square (Firestore trigger)
 *
 * When `pollEtsyOrders` records an Etsy sale (`sales/{saleId}`, `source:
 * 'etsy'`), take the same quantity off the sold variant's Square variation, so
 * the shop register stops offering a piece that sold online.
 *
 * An ADJUSTMENT (IN_STOCK → SOLD), not a PHYSICAL_COUNT: it is a delta, so an
 * in-person sale of another of the same piece at the same moment is not
 * overwritten. The idempotency key is derived from the sale id, so a retried
 * trigger cannot take the piece off twice.
 *
 * Square then sends `inventory.count.updated` for the variation. The webhook
 * finds the product already holding that number (the poll decremented it) and
 * writes nothing, so nothing goes back to Etsy: that is the end of the loop.
 * If Square's count had drifted from ours, Square's number wins there, which is
 * the rule everywhere else (ADR-010).
 *
 * Lives in the maple-square codebase (Square SDK dependency); the poll itself
 * stays in maple-sync without the Square SDK.
 */
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import {
  Square,
  SQUARE_SECRET_NAMES,
  SQUARE_STRING_NAMES,
} from '@maple/firebase/square';
import { ProductRepository } from '@maple/firebase/database';
import { reportSyncFailure } from '@maple/firebase/sync-alerts';

const squareSecretParams = SQUARE_SECRET_NAMES.map((name) =>
  defineSecret(name)
);
const squareStringParams = SQUARE_STRING_NAMES.map((name) =>
  defineString(name)
);

/** One Square adjustment per Etsy sale, however often the trigger runs. */
export function etsySaleIdempotencyKey(saleId: string): string {
  return `etsy-sale-${saleId}`;
}

export const syncEtsySaleToSquare = onDocumentCreated(
  {
    document: 'sales/{saleId}',
    region: 'us-east4',
    secrets: squareSecretParams,
  },
  async (event) => {
    const sale = event.data?.data();
    if (!sale || sale['source'] !== 'etsy') {
      return;
    }

    const saleId = event.params['saleId'] as string;
    const productId = sale['productId'] as string | undefined;
    const variantId = sale['variantId'] as string | undefined;
    const quantitySold = Number(sale['quantitySold'] ?? 0);
    if (!productId || quantitySold <= 0) {
      return;
    }

    const product = await ProductRepository.findById(productId);
    if (!product) {
      console.log('Etsy sale for a missing product, skipping Square', { saleId, productId });
      return;
    }

    const variant =
      product.variants.find((v) => v.id === variantId) ??
      (product.variants.length === 1 ? product.variants[0] : undefined);
    if (!variant?.squareVariationId) {
      console.log('Etsy sale variant has no Square variation, skipping', {
        saleId,
        productId,
        variantId,
      });
      return;
    }

    const secrets = Object.fromEntries(
      squareSecretParams.map((s) => [s.name, s.value()])
    ) as Record<(typeof SQUARE_SECRET_NAMES)[number], string>;
    const strings = Object.fromEntries(
      squareStringParams.map((s) => [s.name, s.value()])
    ) as Record<(typeof SQUARE_STRING_NAMES)[number], string>;
    const square = new Square(secrets, strings);

    try {
      await square.inventoryService.adjustQuantity({
        squareVariationId: variant.squareVariationId,
        locationId: product.squareLocationId ?? square.locationId,
        quantityChange: -quantitySold,
        reason: 'Etsy sale',
        idempotencyKey: etsySaleIdempotencyKey(saleId),
      });
      console.log('Etsy sale taken off Square stock', {
        saleId,
        productId,
        variantId: variant.id,
        quantitySold,
      });
    } catch (error) {
      console.error('Square inventory adjust error (Etsy sale):', error);
      await reportSyncFailure({
        source: 'syncEtsySaleToSquare',
        destination: 'Square',
        entityType: 'Etsy sale stock',
        entityId: saleId,
        entityLabel: product.squareCache?.name,
        error,
      });
    }
  }
);

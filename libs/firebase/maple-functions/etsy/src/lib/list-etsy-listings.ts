/**
 * List Etsy Listings
 *
 * Reads the connected shop's listings from Etsy and cross-references them
 * with Firestore Products (via Product.etsyListingId) so the admin UI can
 * show which listings have already been imported and which are available.
 *
 * Read-only: no writes to Etsy or Firestore. This is the browsing half of
 * the import flow; actual imports go through importEtsyListings.
 *
 * Admin only. Lives in the maple-core codebase since it has no Square dep.
 */
import type { FunctionContext } from '@maple/firebase/functions';
import {
  FirestoreTokenStorage,
  ProductRepository,
} from '@maple/firebase/database';
import { EtsyClient } from '@maple/firebase/etsy';
import type {
  ListEtsyListingsRequest,
  ListEtsyListingsResponse,
  EtsyListingWithSyncInfo,
} from '@maple/ts/firebase/api-types';
import type { EtsySecrets, EtsyStrings } from './etsy-client';

export async function listEtsyListings(
  data: ListEtsyListingsRequest,
  _context: FunctionContext,
  secrets: EtsySecrets,
  strings: EtsyStrings,
): Promise<ListEtsyListingsResponse> {
  const state = data.state ?? 'active';
  const limit = data.limit ?? 100;
  const offset = data.offset ?? 0;

  const client = new EtsyClient({
    apiKey: secrets.ETSY_API_KEY,
    sharedSecret: secrets.ETSY_SHARED_SECRET,
    tokenStorage: FirestoreTokenStorage,
    redirectUri: strings.ETSY_REDIRECT_URI,
  });

  const page = await client.listings.getListings(state, {
    limit,
    offset,
    includes: 'Images,Inventory',
  });

  const listingIds = page.results.map((l) => String(l.listing_id));
  const existingProducts =
    await ProductRepository.findByEtsyListingIds(listingIds);

  // Map Etsy listing_id → Product for O(1) lookup during the zip below.
  const productByListingId = new Map(
    existingProducts
      .filter((p) => p.etsyListingId)
      .map((p) => [p.etsyListingId!, p])
  );

  const listings: EtsyListingWithSyncInfo[] = page.results.map(
    (listing) => {
      const variantCount = listing.inventory?.products?.length ?? 1;
      const product = productByListingId.get(String(listing.listing_id));
      return {
        listing,
        imported: product !== undefined,
        productId: product?.id,
        variantCount,
        isSimple: variantCount <= 1,
      };
    }
  );

  return {
    listings,
    total: page.count,
  };
}

/**
 * What a product still needs before it can be sold in the store, or listed on
 * Etsy. Pure functions: the inventory pipeline view and the server routes
 * share them, so the button and the check can never disagree.
 *
 * @see #379 (inventory pipeline epic), #380
 */
import type { Artist } from './artist';
import type { EtsyListingDefaults } from './etsy';
import {
  getTotalQuantity,
  isInSquare,
  isShopStock,
  type Product,
} from './product';
import { etsyMaterialsFor } from './product-pipeline';

export interface ReadinessCheck {
  key: string;
  /** What is needed, phrased as the thing to have: "A price on every variant". */
  label: string;
  met: boolean;
}

/** The shortest description we would put on Etsy. */
export const ETSY_MIN_DESCRIPTION_LENGTH = 160;

/** The artist fields the sellable check reads. */
export type SellableArtist = Pick<Artist, 'defaultCommissionRate'>;

/**
 * What a draft needs before it can be made sellable at the register.
 * An empty list means it is ready.
 *
 * `artist` is the product's artist, as loaded. An artist can be added before
 * the split is agreed, and a piece is not sold until it is: the commission
 * recorded on the sale would be a guess. Leaving `artist` out counts as not
 * knowing the split.
 */
export function getSellableGaps(
  product: Pick<
    Product,
    'artistId' | 'variants' | 'squareCache' | 'kind' | 'customCommissionRate'
  >,
  artist?: SellableArtist,
): ReadinessCheck[] {
  const hasArtist = (product.artistId ?? '').trim().length > 0;
  const checks: ReadinessCheck[] = [
    {
      // A service rung up at the register (a lesson) is not stock to sell.
      key: 'stock',
      label: 'Shop stock, not a service',
      met: isShopStock(product),
    },
    {
      key: 'name',
      label: 'A name',
      met: (product.squareCache.name ?? '').trim().length > 0,
    },
    {
      key: 'artist',
      label: 'An artist',
      met: hasArtist,
    },
    {
      key: 'split',
      label: "The artist's commission split",
      // Without an artist, "An artist" already says what is missing.
      met:
        !hasArtist ||
        product.customCommissionRate !== undefined ||
        artist?.defaultCommissionRate !== undefined,
    },
    {
      key: 'price',
      label: 'A price on every variant',
      met:
        product.variants.length > 0 &&
        product.variants.every((v) => v.priceCents > 0),
    },
    {
      key: 'quantity',
      label: 'At least one in stock',
      met: getTotalQuantity(product) > 0,
    },
  ];
  return checks.filter((c) => !c.met);
}

export interface EtsyReadiness {
  checks: ReadinessCheck[];
  metCount: number;
  ready: boolean;
}

/**
 * The Etsy checklist for a product. `defaults` are the merged category and
 * artist Etsy templates (`mergeEtsyTemplates`), which supply the taxonomy and
 * shipping profile a listing needs.
 */
export function getEtsyReadiness(
  product: Pick<
    Product,
    | 'status'
    | 'squareItemId'
    | 'squareCache'
    | 'variants'
    | 'listingMode'
    | 'materials'
    | 'dimensions'
  >,
  defaults: EtsyListingDefaults,
): EtsyReadiness {
  const checks: ReadinessCheck[] = [
    {
      key: 'inStore',
      label: 'Selling in the store',
      met: isInSquare(product) && product.status === 'active',
    },
    {
      key: 'photo',
      label: 'A photo',
      met: Boolean(product.squareCache.imageUrl),
    },
    {
      key: 'description',
      label: `A description of at least ${ETSY_MIN_DESCRIPTION_LENGTH} characters`,
      met:
        (product.squareCache.description ?? '').trim().length >=
        ETSY_MIN_DESCRIPTION_LENGTH,
    },
    {
      key: 'materials',
      label: 'Materials',
      met: (etsyMaterialsFor(product, defaults)?.length ?? 0) > 0,
    },
    {
      key: 'dimensions',
      label: 'Size',
      met: (product.dimensions ?? '').trim().length > 0,
    },
    {
      key: 'taxonomy',
      label: 'An Etsy category (from the category or artist template)',
      met: defaults.taxonomyId !== undefined,
    },
    {
      key: 'shipping',
      label: 'A shipping profile (from the category or artist template)',
      met: defaults.shippingProfileId !== undefined,
    },
  ];

  if (product.listingMode === 'individual') {
    checks.push({
      key: 'singlePiece',
      label: 'Quantity of exactly 1 (a one-of-a-kind piece)',
      met: getTotalQuantity(product) === 1,
    });
  }

  const metCount = checks.filter((c) => c.met).length;
  return { checks, metCount, ready: metCount === checks.length };
}

/**
 * A draft that can be made sellable with no one looking at it first (#382):
 * not in Square yet, nothing missing, and its count was made by hand rather
 * than estimated. The bulk "make sellable" action takes exactly these.
 */
export function isReadyToSell(
  product: Pick<
    Product,
    | 'status'
    | 'squareItemId'
    | 'artistId'
    | 'variants'
    | 'squareCache'
    | 'countVerified'
    | 'kind'
    | 'customCommissionRate'
  >,
  artist?: SellableArtist,
): boolean {
  return (
    product.status === 'draft' &&
    !isInSquare(product) &&
    product.countVerified !== false &&
    getSellableGaps(product, artist).length === 0
  );
}

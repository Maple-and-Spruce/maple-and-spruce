/**
 * Product photos: one to recognise the piece, others to sell it.
 *
 * An **identification photo** answers "which one is this?" at the register and
 * in the portal. It can be a quick crop from a photo of the shelf, so it goes
 * to Square as the item's image (the tile staff tap at the register) and is
 * shown in the inventory list. A draft can have one before it is in Square.
 *
 * **Listing photos** are the good ones, taken to sell the piece. They go to
 * Etsy now and the website later, never to Square.
 *
 * Both are stored in Firebase Storage under `products/{id}/`, so they belong
 * to Firestore rather than to Square.
 */
import type { Product } from './product';

/** A photo stored in Firebase Storage. */
export interface ProductPhoto {
  /** Download URL (carries a download token, so the path needs no public read rule). */
  url: string;
  /** Object path in the default bucket, for replacing or deleting it. */
  storagePath: string;
  /**
   * `walkthrough`: cropped from the shop walkthrough photos.
   * `upload`: uploaded by hand in the portal.
   */
  source?: ProductPhotoSource;
}

export type ProductPhotoSource = 'walkthrough' | 'upload';

export type ProductPhotoKind = 'identification' | 'listing';

/** Etsy takes at most 10 images on a listing. */
export const MAX_LISTING_PHOTOS = 10;

/** Where a product's photo of a given kind is stored. */
export function productPhotoPath(
  productId: string,
  kind: ProductPhotoKind,
  fileId: string,
  extension: string,
): string {
  return kind === 'identification'
    ? `products/${productId}/identification/${fileId}.${extension}`
    : `products/${productId}/listing/${fileId}.${extension}`;
}

type PhotoFields = Pick<
  Product,
  'identificationPhoto' | 'listingPhotos' | 'squareCache'
>;

/**
 * The picture that best says which piece this is: its identification photo,
 * else whatever image Square has, else its first listing photo.
 */
export function identifyingImageUrl(product: PhotoFields): string | undefined {
  return (
    product.identificationPhoto?.url ??
    product.squareCache?.imageUrl ??
    product.listingPhotos?.[0]?.url
  );
}

/**
 * The images to put on an Etsy listing, in order.
 *
 * Listing photos when there are any. Otherwise Square's image, but only for a
 * product with no identification photo: once a product has one, Square's
 * image *is* that shelf crop, which is not fit to sell from. Products photographed
 * before the split keep using the image they already had in Square.
 */
export function etsyImageUrls(product: PhotoFields): string[] {
  const listing = (product.listingPhotos ?? []).map((p) => p.url);
  if (listing.length > 0) return listing.slice(0, MAX_LISTING_PHOTOS);
  if (!product.identificationPhoto && product.squareCache?.imageUrl) {
    return [product.squareCache.imageUrl];
  }
  return [];
}

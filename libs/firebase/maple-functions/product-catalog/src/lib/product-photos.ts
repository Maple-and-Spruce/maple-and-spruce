/**
 * Product photos (see `product-photos.ts` in the domain).
 *
 * - `uploadProductPhoto` stores an identification or listing photo in Firebase
 *   Storage. An identification photo replaces the last one and, when the
 *   product is in Square, becomes its Square image too.
 * - `removeProductPhoto` takes one away.
 * - `sendIdentificationPhotoToSquare` is how a draft's photo reaches Square
 *   when it is made sellable.
 *
 * Admin and clerk, on the productCatalog router.
 */
import { randomUUID } from 'node:crypto';
import {
  type FunctionContext,
  FirebaseProject,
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
import {
  isInSquare,
  MAX_LISTING_PHOTOS,
  productPhotoPath,
  type Product,
  type ProductPhoto,
  type ProductPhotoKind,
} from '@maple/ts/domain';
import { imageUploadValidation } from '@maple/ts/validation';
import { getStorage } from 'firebase-admin/storage';
import type {
  RemoveProductPhotoRequest,
  RemoveProductPhotoResponse,
  UploadProductPhotoRequest,
  UploadProductPhotoResponse,
} from '@maple/ts/firebase/api-types';

/** Square and Etsy both take these, and nothing else in common. */
export const PRODUCT_PHOTO_TYPES = [
  'image/jpeg',
  'image/pjpeg',
  'image/png',
  'image/gif',
] as const;
/** Square's cap. */
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

const KINDS: readonly ProductPhotoKind[] = ['identification', 'listing'];

function bucket() {
  return getStorage().bucket(FirebaseProject.storageBucket);
}

function extensionFor(contentType: string): string {
  const sub = contentType.split('/')[1] ?? 'jpg';
  return sub === 'jpeg' || sub === 'pjpeg' ? 'jpg' : sub;
}

/** Saves the bytes and returns a token URL, so the path needs no public rule. */
async function savePhoto(
  storagePath: string,
  buffer: Buffer,
  contentType: string,
): Promise<string> {
  const token = randomUUID();
  const b = bucket();
  await b.file(storagePath).save(buffer, {
    metadata: {
      contentType,
      metadata: { firebaseStorageDownloadTokens: token },
    },
  });
  return `https://firebasestorage.googleapis.com/v0/b/${b.name}/o/${encodeURIComponent(storagePath)}?alt=media&token=${token}`;
}

async function deletePhotoFile(storagePath: string): Promise<void> {
  try {
    await bucket().file(storagePath).delete({ ignoreNotFound: true });
  } catch (err) {
    // The record no longer points at it; a stray file costs nothing to keep.
    console.warn('Could not delete product photo file', storagePath, err);
  }
}

/**
 * Puts the product's identification photo on its Square item as the primary
 * image, so staff see it at the register. Best effort: a sale must not fail
 * for a picture, so a Square error is logged and the product returned as is.
 */
export async function sendIdentificationPhotoToSquare(
  product: Product,
  square: Square,
): Promise<Product> {
  const photo = product.identificationPhoto;
  if (!photo || !isInSquare(product)) return product;

  try {
    const file = bucket().file(photo.storagePath);
    const [[buffer], [metadata]] = await Promise.all([
      file.download(),
      file.getMetadata(),
    ]);
    const contentType = metadata.contentType ?? 'image/jpeg';
    const result = await square.catalogService.uploadImage({
      squareItemId: product.squareItemId,
      imageBlob: new Blob([new Uint8Array(buffer)], { type: contentType }),
      filename: `product-${product.id}.${extensionFor(contentType)}`,
      caption: product.squareCache.name,
      isPrimary: true,
    });
    await ProductRepository.updateSquareCache(
      product.id,
      { imageUrl: result.imageUrl },
      result.squareCatalogVersion,
    );
    return {
      ...product,
      squareCatalogVersion: result.squareCatalogVersion,
      squareCache: { ...product.squareCache, imageUrl: result.imageUrl },
    };
  } catch (err) {
    console.warn('Identification photo did not reach Square', product.id, err);
    return product;
  }
}

export async function uploadProductPhoto(
  data: UploadProductPhotoRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings,
): Promise<UploadProductPhotoResponse> {
  const { productId, kind, imageBase64, contentType } = data;
  if (!productId) throwInvalidArgument('productId is required');
  if (!KINDS.includes(kind)) {
    throwInvalidArgument('kind must be "identification" or "listing"');
  }

  const validation = imageUploadValidation({
    imageBase64,
    contentType,
    allowedMimeTypes: PRODUCT_PHOTO_TYPES,
    maxSizeBytes: MAX_PHOTO_BYTES,
  });
  if (validation.hasErrors()) throwValidationError(validation.getErrors());

  const existing = await ProductRepository.findById(productId);
  if (!existing) throwNotFound('Product', productId);

  const listing = existing.listingPhotos ?? [];
  if (kind === 'listing' && listing.length >= MAX_LISTING_PHOTOS) {
    throwInvalidArgument(
      `A product takes at most ${MAX_LISTING_PHOTOS} listing photos, as Etsy does.`,
    );
  }

  const storagePath = productPhotoPath(
    productId,
    kind,
    randomUUID(),
    extensionFor(contentType),
  );
  const url = await savePhoto(
    storagePath,
    Buffer.from(imageBase64, 'base64'),
    contentType,
  );
  const photo: ProductPhoto = {
    url,
    storagePath,
    source: data.source === 'walkthrough' ? 'walkthrough' : 'upload',
  };

  if (kind === 'listing') {
    const product = await ProductRepository.setPhotos(productId, {
      listingPhotos: [...listing, photo],
    });
    return { product, photo };
  }

  let product = await ProductRepository.setPhotos(productId, {
    identificationPhoto: photo,
  });
  if (existing.identificationPhoto) {
    await deletePhotoFile(existing.identificationPhoto.storagePath);
  }
  if (isInSquare(product)) {
    product = await sendIdentificationPhotoToSquare(
      product,
      new Square(secrets, strings),
    );
  }
  return { product, photo };
}

export async function removeProductPhoto(
  data: RemoveProductPhotoRequest,
): Promise<RemoveProductPhotoResponse> {
  const { productId, storagePath } = data;
  if (!productId) throwInvalidArgument('productId is required');
  if (!storagePath) throwInvalidArgument('storagePath is required');

  const existing = await ProductRepository.findById(productId);
  if (!existing) throwNotFound('Product', productId);

  let product: Product;
  if (existing.identificationPhoto?.storagePath === storagePath) {
    // Square keeps the image it already has; it is replaced by the next one.
    product = await ProductRepository.setPhotos(productId, {
      identificationPhoto: null,
    });
  } else {
    const listing = existing.listingPhotos ?? [];
    if (!listing.some((p) => p.storagePath === storagePath)) {
      throwNotFound('Product photo', storagePath);
    }
    product = await ProductRepository.setPhotos(productId, {
      listingPhotos: listing.filter((p) => p.storagePath !== storagePath),
    });
  }

  await deletePhotoFile(storagePath);
  return { product };
}

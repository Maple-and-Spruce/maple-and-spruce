/**
 * productCatalog — the shop product writes that go through Square, as one
 * Cloud Function in `maple-square` (ADR-029, #68).
 *
 * Every route is gated `[Admin, Clerk]`, as on the `products` router: the
 * clerk runs the shop floor. The reads, deletes and categories are on
 * `products` in `maple-core`; these stay apart because they need the Square
 * SDK and its secrets, and a router is per codebase.
 *
 * Every route already held the same Square access token and strings as its own
 * function, so sharing one widens nothing.
 *
 * Each route spells its gate and secrets out in full:
 * `tools/check-callable-roles.ts` reads `requiringRole` off the AST and cannot
 * see through a helper.
 */
import { Functions, Role } from '@maple/firebase/functions';
import {
  SQUARE_SECRET_NAMES,
  SQUARE_STRING_NAMES,
} from '@maple/firebase/square';
import type {
  AssignRegisterCodesRequest,
  AssignRegisterCodesResponse,
  CreateProductRequest,
  CreateProductResponse,
  MakeProductSellableRequest,
  MakeProductSellableResponse,
  MakeProductsSellableRequest,
  MakeProductsSellableResponse,
  UpdateProductRequest,
  UpdateProductResponse,
  RemoveProductPhotoRequest,
  RemoveProductPhotoResponse,
  UploadProductImageRequest,
  UploadProductImageResponse,
  UploadProductPhotoRequest,
  UploadProductPhotoResponse,
} from '@maple/ts/firebase/api-types';
import { assignRegisterCodesToProducts } from './assign-register-codes';
import { createProduct } from './create-product';
import { makeProductSellable } from './make-product-sellable';
import { makeProductsSellable } from './make-products-sellable';
import { removeProductPhoto, uploadProductPhoto } from './product-photos';
import { updateProduct } from './update-product';
import { uploadProductImage } from './upload-product-image';

export const productCatalog = Functions.router(
  'productCatalog',
  {
    /** A new Square catalog item with its variations and stock, then the Firestore record. */
    createProduct: Functions.endpoint
      .requiringRole([Role.Admin, Role.Clerk])
      .usingSecrets(...SQUARE_SECRET_NAMES)
      .usingStrings(...SQUARE_STRING_NAMES)
      .asRoute<CreateProductRequest, CreateProductResponse>(createProduct),

    /** Square-owned fields and stock go to Square first; the rest straight to Firestore. */
    updateProduct: Functions.endpoint
      .requiringRole([Role.Admin, Role.Clerk])
      .usingSecrets(...SQUARE_SECRET_NAMES)
      .usingStrings(...SQUARE_STRING_NAMES)
      .asRoute<UpdateProductRequest, UpdateProductResponse>(updateProduct),

    /** A draft goes into Square with its stock, so it can be sold at the register (#380). */
    makeProductSellable: Functions.endpoint
      .requiringRole([Role.Admin, Role.Clerk])
      .usingSecrets(...SQUARE_SECRET_NAMES)
      .usingStrings(...SQUARE_STRING_NAMES)
      .asRoute<MakeProductSellableRequest, MakeProductSellableResponse>(
        makeProductSellable,
      ),

    /** Register codes for stock already in Square that has none (#381). */
    assignRegisterCodes: Functions.endpoint
      .requiringRole([Role.Admin, Role.Clerk])
      .usingSecrets(...SQUARE_SECRET_NAMES)
      .usingStrings(...SQUARE_STRING_NAMES)
      .asRoute<AssignRegisterCodesRequest, AssignRegisterCodesResponse>(
        assignRegisterCodesToProducts,
      ),

    /** Every draft that is ready to sell goes into Square at once (#382). */
    makeProductsSellable: Functions.endpoint
      .requiringRole([Role.Admin, Role.Clerk])
      .usingSecrets(...SQUARE_SECRET_NAMES)
      .usingStrings(...SQUARE_STRING_NAMES)
      .asRoute<MakeProductsSellableRequest, MakeProductsSellableResponse>(
        makeProductsSellable,
      ),

    /** The product's primary image, stored on Square's CDN. */
    uploadProductImage: Functions.endpoint
      .requiringRole([Role.Admin, Role.Clerk])
      .usingSecrets(...SQUARE_SECRET_NAMES)
      .usingStrings(...SQUARE_STRING_NAMES)
      .asRoute<UploadProductImageRequest, UploadProductImageResponse>(
        uploadProductImage,
      ),

    /**
     * An identification photo (Storage, and Square's image when in Square) or a
     * listing photo (Storage only, for Etsy and the site).
     */
    uploadProductPhoto: Functions.endpoint
      .requiringRole([Role.Admin, Role.Clerk])
      .usingSecrets(...SQUARE_SECRET_NAMES)
      .usingStrings(...SQUARE_STRING_NAMES)
      .asRoute<UploadProductPhotoRequest, UploadProductPhotoResponse>(
        uploadProductPhoto,
      ),

    /** Takes one photo off a product and deletes its file. Square keeps its image. */
    removeProductPhoto: Functions.endpoint
      .requiringRole([Role.Admin, Role.Clerk])
      .usingSecrets(...SQUARE_SECRET_NAMES)
      .usingStrings(...SQUARE_STRING_NAMES)
      .asRoute<RemoveProductPhotoRequest, RemoveProductPhotoResponse>(
        removeProductPhoto,
      ),
  },
  {
    // Making drafts sellable writes them to Square one at a time, ~1.5s each.
    // At the 60s default a 70-draft run was cut off at the gateway while the
    // instance carried on and finished, so the dialog reported a failure for a
    // run that had worked. 9 minutes covers a few hundred drafts.
    timeoutSeconds: 540,
  },
);

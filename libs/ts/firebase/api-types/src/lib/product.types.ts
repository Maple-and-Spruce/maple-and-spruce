/**
 * Product API request/response types
 *
 * Types for Firebase Cloud Function calls related to products.
 * These are shared between client and server for type-safe API calls.
 */
import type {
  Product,
  CreateProductInput,
  UpdateProductInput,
  ProductStatus,
  ImportProductInput,
  SplitPart,
  ProductPhoto,
  ProductPhotoKind,
  ProductPhotoSource,
} from '@maple/ts/domain';

// ============================================================================
// Get Products
// ============================================================================

export interface GetProductsRequest {
  /** Filter by artist ID */
  artistId?: string;
  /** Filter by status */
  status?: ProductStatus;
}

export interface GetProductsResponse {
  products: Product[];
}

// ============================================================================
// Get Product by ID
// ============================================================================

export interface GetProductRequest {
  id: string;
}

export interface GetProductResponse {
  product: Product;
}

// ============================================================================
// Create Product
// ============================================================================

export interface CreateProductRequest extends CreateProductInput {}

export interface CreateProductResponse {
  product: Product;
}

// ============================================================================
// Update Product
// ============================================================================

export interface UpdateProductRequest extends UpdateProductInput {}

export interface UpdateProductResponse {
  product: Product;
}

// ============================================================================
// Import Products (#382)
// ============================================================================

/** The drafts the import page previewed (see `buildImportPreview`). */
export interface ImportProductsRequest {
  products: ImportProductInput[];
}

export interface ImportProductsResponse {
  created: Product[];
  /** Import keys a product already carried: not created again. */
  skipped: string[];
  invalid: Array<{ importKey: string; name: string; message: string }>;
}

// ============================================================================
// Split Product (#382)
// ============================================================================

/** Take pieces off a draft into new drafts. */
export interface SplitProductRequest {
  id: string;
  parts: SplitPart[];
}

export interface SplitProductResponse {
  created: Product[];
  /** The original with what is left, or null when the parts took it all. */
  remaining: Product | null;
}

// ============================================================================
// Make Products Sellable (#382)
// ============================================================================

/**
 * Make every draft that is ready to sell (`isReadyToSell`) sellable at once.
 * `dryRun` only counts.
 */
export interface MakeProductsSellableRequest {
  dryRun?: boolean;
}

export interface MakeProductsSellableResponse {
  dryRun: boolean;
  /** On a dry run, the drafts that would be made sellable. */
  sold: Array<{ productId: string; name: string }>;
  failed: Array<{ productId: string; name: string; message: string }>;
}

// ============================================================================
// Make Product Sellable (#380)
// ============================================================================

/** Put a draft in Square, so it can be rung up at the register. */
export interface MakeProductSellableRequest {
  id: string;
}

export interface MakeProductSellableResponse {
  product: Product;
}

// ============================================================================
// Assign Register Codes (#381)
// ============================================================================

/**
 * Give a register code to every variant in Square that has none yet (an
 * empty or `prd_…` SKU), from its artist's letter. `dryRun` only counts.
 */
export interface AssignRegisterCodesRequest {
  dryRun?: boolean;
}

export interface RegisterCodeAssignment {
  productId: string;
  name: string;
  /** The new codes; empty on a dry run. */
  codes: string[];
  /** How many variants get a code. */
  variantCount: number;
}

export interface AssignRegisterCodesResponse {
  dryRun: boolean;
  assigned: RegisterCodeAssignment[];
  /** Products waiting on their artist to be given a letter. */
  needsLetter: Array<{ artistId: string; artistName: string; productCount: number }>;
  /** Products Square refused; their codes were not saved. */
  failed: Array<{ productId: string; name: string; message: string }>;
}

// ============================================================================
// Delete Product
// ============================================================================

export interface DeleteProductRequest {
  id: string;
}

export interface DeleteProductResponse {
  success: boolean;
}

// ============================================================================
// Upload Product Image
// ============================================================================

export interface UploadProductImageRequest {
  /** Product ID (required - product must exist in Firestore) */
  productId: string;
  /** Base64-encoded image data */
  imageBase64: string;
  /** MIME type of the image (e.g., 'image/jpeg', 'image/png') */
  contentType: string;
  /** Optional caption for the image */
  caption?: string;
}

export interface UploadProductImageResponse {
  success: boolean;
  /** Public URL of the uploaded image (hosted by Square) */
  imageUrl: string;
  /** Square image ID */
  squareImageId: string;
}

// ============================================================================
// Product photos (identification for Square, listing for Etsy and the site)
// ============================================================================

export interface UploadProductPhotoRequest {
  productId: string;
  kind: ProductPhotoKind;
  /** Base64-encoded JPEG, PNG or GIF */
  imageBase64: string;
  contentType: string;
  /** `walkthrough` for a crop from the shop walkthrough photos; default `upload`. */
  source?: ProductPhotoSource;
}

export interface UploadProductPhotoResponse {
  product: Product;
  photo: ProductPhoto;
}

export interface RemoveProductPhotoRequest {
  productId: string;
  /** The photo's `storagePath`, which names it uniquely. */
  storagePath: string;
}

export interface RemoveProductPhotoResponse {
  product: Product;
}

// ============================================================================
// Sync from Etsy
// ============================================================================

export interface SyncEtsyProductsRequest {
  /** Only sync products that have changed since this date */
  since?: string;
}

export interface SyncEtsyProductsResponse {
  /** Number of products created */
  created: number;
  /** Number of products updated */
  updated: number;
  /** Number of products unchanged */
  unchanged: number;
  /** Any errors encountered */
  errors: string[];
}

// ============================================================================
// Send a product's quantities to Square by hand
// ============================================================================

export interface SyncInventoryToSquareRequest {
  productId: string;
}

export interface SyncInventoryToSquareResponse {
  success: boolean;
  error?: string;
  syncedVariants: number;
}

/**
 * Class API request/response types
 *
 * Types for Firebase Cloud Function calls related to classes/workshops.
 * These are shared between client and server for type-safe API calls.
 */
import type {
  Class,
  CreateClassInput,
  UpdateClassInput,
  ClassStatus,
  PublicClass,
} from '@maple/ts/domain';

// ============================================================================
// Get Classes (Admin)
// ============================================================================

export interface GetClassesRequest {
  /** Optional status filter */
  status?: ClassStatus;
  /** Filter by category */
  categoryId?: string;
  /** Filter by instructor */
  instructorId?: string;
  /** Only return classes scheduled in the future */
  upcoming?: boolean;
}

export interface GetClassesResponse {
  classes: Class[];
}

// ============================================================================
// Get Class by ID
// ============================================================================

export interface GetClassRequest {
  id: string;
}

export interface GetClassResponse {
  class: Class;
}

// ============================================================================
// Create Class
// ============================================================================

export interface CreateClassRequest extends CreateClassInput {}

export interface CreateClassResponse {
  class: Class;
}

// ============================================================================
// Update Class
// ============================================================================

export interface UpdateClassRequest extends UpdateClassInput {}

export interface UpdateClassResponse {
  class: Class;
}

// ============================================================================
// Delete Class
// ============================================================================

export interface DeleteClassRequest {
  id: string;
}

export interface DeleteClassResponse {
  success: boolean;
}

// ============================================================================
// Upload Class Image
// ============================================================================

export interface UploadClassImageRequest {
  /** Class ID (optional - can upload before creating class) */
  classId?: string;
  /** Base64-encoded image data */
  imageBase64: string;
  /** MIME type of the image (e.g., 'image/jpeg', 'image/png') */
  contentType: string;
  /**
   * Card-sized copy of the same photo (~800 px), shown in class listings so a
   * card does not download the full image. Optional: an older client may not
   * send one, and the class then falls back to `imageUrl` on cards.
   */
  thumbnailBase64?: string;
  /** MIME type of the thumbnail. Required when `thumbnailBase64` is sent. */
  thumbnailContentType?: string;
}

export interface UploadClassImageResponse {
  success: boolean;
  /** Public URL of the uploaded image */
  url: string;
  /** Public URL of the thumbnail, when one was uploaded. */
  thumbnailUrl?: string;
}

// ============================================================================
// Upload Class Gallery Image
// ============================================================================

export interface UploadClassGalleryImageRequest {
  /** Class ID (optional - can upload before creating class) */
  classId?: string;
  /** Base64-encoded image data */
  imageBase64: string;
  /** MIME type of the image (e.g., 'image/jpeg', 'image/png') */
  contentType: string;
}

export interface UploadClassGalleryImageResponse {
  success: boolean;
  /** Public URL of the uploaded gallery image */
  url: string;
}

// ============================================================================
// Duplicate Class
// ============================================================================

export interface DuplicateClassRequest {
  /** ID of the source class to copy. */
  sourceClassId: string;
}

export interface DuplicateClassResponse {
  /** The newly created class (status: draft, sessions: empty, name suffixed). */
  class: Class;
}

// ============================================================================
// Get Public Class by ID (no auth required - for website/Webflow)
// ============================================================================

export interface GetPublicClassRequest {
  id: string;
}

export interface GetPublicClassResponse {
  class: PublicClass;
}

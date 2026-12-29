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
  ClassMonthPlan,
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
}

export interface UploadClassImageResponse {
  success: boolean;
  /** Public URL of the uploaded image */
  url: string;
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
// Month plans (admin): when Home may ask about a month's classes again
// ============================================================================

export type GetClassMonthPlansRequest = Record<string, never>;

export interface GetClassMonthPlansResponse {
  /** This month's plan and later ones. Months nobody has answered are omitted. */
  plans: ClassMonthPlan[];
}

/** Replaces whatever was decided about the month. */
export interface SetClassMonthPlanRequest {
  /** `YYYY-MM` */
  month: string;
  /** `YYYY-MM-DD`: do not ask before then. */
  quietUntil?: string;
  /** Enough classes: do not ask again. */
  settled?: boolean;
}

export interface SetClassMonthPlanResponse {
  plan: ClassMonthPlan;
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

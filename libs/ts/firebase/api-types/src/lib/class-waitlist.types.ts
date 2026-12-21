/**
 * Class waitlist API request/response types
 *
 * Public endpoints used by the embedded Webflow registration widget when
 * a class is full, plus an admin read endpoint for the portal roster.
 */
import type { ClassWaitlistEntry, WaitlistFollowUp } from '@maple/ts/domain';

// ============================================================================
// Add to Class Waitlist (public — no auth)
// ============================================================================

export interface AddToClassWaitlistRequest {
  classId: string;
  email: string;
  /**
   * Private-hours classes: ISO start of the hour to wait for. Omit to wait
   * for the whole class, or any hour of a private-hours class.
   */
  slotStart?: string;
}

export interface AddToClassWaitlistResponse {
  /** True if a new entry was created; false if the email was already on the list. */
  added: boolean;
}

// ============================================================================
// Get Class Waitlist (admin — portal roster)
// ============================================================================

export interface GetClassWaitlistRequest {
  classId: string;
}

export interface GetClassWaitlistResponse {
  /** Waitlist entries for the class, ordered earliest signup first. */
  entries: ClassWaitlistEntry[];
  /** Total number of entries (equals `entries.length`; sent explicitly for convenience). */
  count: number;
}

// ============================================================================
// Get Class Waitlist Counts (admin — classes-list column)
// ============================================================================

/** No filters — returns waitlist counts for every class in one call. */
export type GetClassWaitlistCountsRequest = Record<string, never>;

export interface GetClassWaitlistCountsResponse {
  /** `classId -> waitlist entry count`. Classes with no waitlist are omitted. */
  counts: Record<string, number>;
}

// ============================================================================
// Waitlist follow-up (admin review page, `classWaitlist` router)
// ============================================================================

export type GetWaitlistFollowUpsRequest = Record<string, never>;

export interface GetWaitlistFollowUpsResponse {
  /** Categories with people to tell and open classes to tell them about. */
  followUps: WaitlistFollowUp[];
}

export interface SendWaitlistFollowUpRequest {
  categoryId: string;
  /** The people left ticked on the page. */
  emails: string[];
}

export interface SendWaitlistFollowUpResponse {
  sent: number;
  /**
   * People who were ticked but no longer qualify: already emailed, booked
   * since the page loaded, opted out, or the classes filled up.
   */
  skipped: number;
  /** Emails that could not be queued. These people are still on the list. */
  failed: number;
}

// ============================================================================
// "Stop these emails" (public, the link in the follow-up email)
// ============================================================================

export interface OptOutOfWaitlistEmailsRequest {
  /** The secret from the email's link. */
  token: string;
}

export interface OptOutOfWaitlistEmailsResponse {
  ok: true;
}

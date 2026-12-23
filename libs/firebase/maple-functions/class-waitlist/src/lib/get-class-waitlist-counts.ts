/**
 * Get Class Waitlist Counts
 *
 * Returns a `classId -> waitlist count` map for every class in one call.
 * Admin-only, used by the classes-list "Waitlist" column so the count is
 * visible at a glance without opening each roster.
 */
import { ClassWaitlistRepository } from '@maple/firebase/database';
import type {
  GetClassWaitlistCountsResponse,
} from '@maple/ts/firebase/api-types';

export async function getClassWaitlistCounts(): Promise<GetClassWaitlistCountsResponse> {
  const counts = await ClassWaitlistRepository.countsByClass();
  return { counts };
}

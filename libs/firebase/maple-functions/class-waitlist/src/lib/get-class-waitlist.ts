/**
 * Get Class Waitlist
 *
 * Returns the waitlist entries for a class plus a total count. Admin-only,
 * used by the portal class roster page. The class waitlist is an informal
 * broadcast list (email + signup time only), so entries are returned ordered
 * earliest-signup-first for a stable display.
 */
import { throwInvalidArgument } from '@maple/firebase/functions';
import { ClassWaitlistRepository } from '@maple/firebase/database';
import type {
  GetClassWaitlistRequest,
  GetClassWaitlistResponse,
} from '@maple/ts/firebase/api-types';

export async function getClassWaitlist(
  data: GetClassWaitlistRequest
): Promise<GetClassWaitlistResponse> {
  if (!data.classId) throwInvalidArgument('Class ID is required');

  const entries = await ClassWaitlistRepository.findByClassId(data.classId);

  // Stored keyed by email with no inherent order — sort by signup time so the
  // portal shows a stable, meaningful "who joined first" list.
  entries.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  return { entries, count: entries.length };
}

/**
 * Admin Resume Craft Club Subscription (admin-only, Square)
 *
 * Resumes a paused Square subscription and marks the member active again.
 */
import {
  type FunctionContext,
  throwInvalidArgument,
  throwNotFound,
  throwFailedPrecondition,
} from '@maple/firebase/functions';
import { Square, type SquareSecrets, type SquareStrings } from '@maple/firebase/square';
import { CraftClubMemberRepository } from '@maple/firebase/database';
import type {
  AdminCraftClubSubscriptionActionRequest,
  AdminCraftClubSubscriptionActionResponse,
} from '@maple/ts/firebase/api-types';

export async function adminResumeCraftClubSubscription(
  data: AdminCraftClubSubscriptionActionRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings
): Promise<AdminCraftClubSubscriptionActionResponse> {
  if (!data.id) throwInvalidArgument('Member ID is required');

  const member = await CraftClubMemberRepository.findById(data.id);
  if (!member) throwNotFound('Craft Club member', data.id);
  if (!member.squareSubscriptionId) {
    throwFailedPrecondition('Member has no subscription to resume.');
  }

  const square = new Square(secrets, strings);
  await square.subscriptionsService.resume(member.squareSubscriptionId);

  const updated = await CraftClubMemberRepository.update({
    id: member.id,
    status: 'active',
  });
  return { member: updated };
}

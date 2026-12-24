/**
 * Admin Pause Craft Club Subscription (admin-only, Square)
 *
 * Pauses Square billing for a member's subscription and mirrors the paused
 * state onto the member record. Resume with adminResumeCraftClubSubscription.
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

export async function adminPauseCraftClubSubscription(
  data: AdminCraftClubSubscriptionActionRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings
): Promise<AdminCraftClubSubscriptionActionResponse> {
  if (!data.id) throwInvalidArgument('Member ID is required');

  const member = await CraftClubMemberRepository.findById(data.id);
  if (!member) throwNotFound('Craft Club member', data.id);
  if (!member.squareSubscriptionId) {
    throwFailedPrecondition('Member has no subscription to pause.');
  }

  const square = new Square(secrets, strings);
  await square.subscriptionsService.pause(member.squareSubscriptionId);

  const updated = await CraftClubMemberRepository.update({
    id: member.id,
    status: 'paused',
  });
  return { member: updated };
}

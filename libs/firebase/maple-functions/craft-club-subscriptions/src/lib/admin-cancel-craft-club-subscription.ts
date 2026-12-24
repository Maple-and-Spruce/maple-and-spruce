/**
 * Admin Cancel Craft Club Subscription (admin-only, Square)
 *
 * Cancels a member's Square subscription at period end, marks the member
 * cancelled (access through the period end), and emails a confirmation.
 */
import {
  type FunctionContext,
  throwInvalidArgument,
  throwNotFound,
  throwFailedPrecondition,
} from '@maple/firebase/functions';
import { Square, type SquareSecrets, type SquareStrings } from '@maple/firebase/square';
import { CraftClubMemberRepository, getDb } from '@maple/firebase/database';
import { formatCraftClubDate } from '@maple/ts/domain';
import type {
  AdminCraftClubSubscriptionActionRequest,
  AdminCraftClubSubscriptionActionResponse,
} from '@maple/ts/firebase/api-types';

export async function adminCancelCraftClubSubscription(
  data: AdminCraftClubSubscriptionActionRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings
): Promise<AdminCraftClubSubscriptionActionResponse> {
  if (!data.id) throwInvalidArgument('Member ID is required');

  const member = await CraftClubMemberRepository.findById(data.id);
  if (!member) throwNotFound('Craft Club member', data.id);
  if (!member.squareSubscriptionId) {
    throwFailedPrecondition('Member has no subscription to cancel.');
  }

  const square = new Square(secrets, strings);
  const result = await square.subscriptionsService.cancel(
    member.squareSubscriptionId
  );

  const updated = await CraftClubMemberRepository.update({
    id: member.id,
    status: 'cancelled',
    cancelledAt: new Date(),
    currentPeriodEndsAt: result.canceledDate
      ? new Date(result.canceledDate)
      : member.currentPeriodEndsAt,
  });

  await getDb()
    .collection('mail')
    .add({
      to: updated.email,
      template: {
        name: 'craft-club-cancelled',
        data: {
          name: updated.name ?? '',
          periodEnd: formatCraftClubDate(updated.currentPeriodEndsAt),
        },
      },
    });

  return { member: updated };
}

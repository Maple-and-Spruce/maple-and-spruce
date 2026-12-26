/**
 * Cancel Craft Club Subscription (public, session-gated, Square)
 *
 * Self-service cancellation. Cancels the Square subscription at the end of the
 * current billing period (Square stops billing on the boundary), then marks the
 * member cancelled with access through the period end.
 */
import { type FunctionContext, throwFailedPrecondition } from '@maple/firebase/functions';
import { Square, type SquareSecrets, type SquareStrings } from '@maple/firebase/square';
import {
  CraftClubMemberRepository,
  CraftClubTokenRepository,
  getDb,
} from '@maple/firebase/database';
import {
  toCraftClubMemberPublicView,
  formatCraftClubDate,
} from '@maple/ts/domain';
import type {
  CancelCraftClubSubscriptionRequest,
  CancelCraftClubSubscriptionResponse,
} from '@maple/ts/firebase/api-types';

export async function cancelCraftClubSubscription(
  data: CancelCraftClubSubscriptionRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings
): Promise<CancelCraftClubSubscriptionResponse> {
  const memberId = await CraftClubTokenRepository.resolveSession(
    data.sessionToken
  );
  if (!memberId) {
    throwFailedPrecondition(
      'Your session has expired. Please request a new link.'
    );
  }

  const member = await CraftClubMemberRepository.findById(memberId);
  if (!member) {
    throwFailedPrecondition('Membership not found.');
  }
  if (!member.squareSubscriptionId) {
    throwFailedPrecondition('No active subscription to cancel.');
  }

  const square = new Square(secrets, strings);
  const result = await square.subscriptionsService.cancel(
    member.squareSubscriptionId
  );

  const updated = await CraftClubMemberRepository.update({
    id: member.id,
    status: 'cancelled',
    cancelledAt: new Date(),
    // Access continues until the period end Square reports.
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

  return { member: toCraftClubMemberPublicView(updated) };
}

/**
 * craftClubSubscriptions: starting, pausing and cancelling the monthly Craft
 * Club charge in Square, and changing the card it uses, as one Cloud Function
 * in `maple-square` (ADR-029, #71). Every route holds the Square credentials,
 * as each did when it was its own function.
 *
 * Three routes are for the studio and admin-only. The other three are public,
 * because members have no login and call them from the website: starting needs
 * an email Katie has approved, and the others need a session from an emailed
 * link. The two that take a card enforce App Check and the payment limits
 * (ADR-037).
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts` reads
 * `requiringRole` off the AST and cannot see through a helper.
 */
import { Functions, Role, paymentThrottles } from '@maple/firebase/functions';
import { SQUARE_SECRET_NAMES, SQUARE_STRING_NAMES } from '@maple/firebase/square';
import { craftClubSubscriptionsApi } from '@maple/ts/firebase/api-contract';
import { adminCancelCraftClubSubscription } from './admin-cancel-craft-club-subscription';
import { adminPauseCraftClubSubscription } from './admin-pause-craft-club-subscription';
import { adminResumeCraftClubSubscription } from './admin-resume-craft-club-subscription';
import { cancelCraftClubSubscription } from './cancel-craft-club-subscription';
import { createCraftClubSubscription } from './create-craft-club-subscription';
import { updateCraftClubPaymentMethod } from './update-craft-club-payment-method';

export const craftClubSubscriptions = Functions.router(craftClubSubscriptionsApi, {
  /** Saves the card and starts the monthly charge. */
  createCraftClubSubscription: Functions.endpoint
    .withAppCheck('enforce')
    .throttling('createCraftClubSubscription', paymentThrottles('email'))
    .usingSecrets(...SQUARE_SECRET_NAMES)
    .usingStrings(...SQUARE_STRING_NAMES, 'CRAFT_CLUB_PLAN_VARIATION_ID')
    .asRoute(createCraftClubSubscription),

  /** The member cancels. They keep access until the paid period ends. */
  cancelCraftClubSubscription: Functions.endpoint
    .usingSecrets(...SQUARE_SECRET_NAMES)
    .usingStrings(...SQUARE_STRING_NAMES)
    .asRoute(cancelCraftClubSubscription),

  /** The member changes the card. */
  updateCraftClubPaymentMethod: Functions.endpoint
    .withAppCheck('enforce')
    .throttling('updateCraftClubPaymentMethod', paymentThrottles('sessionToken'))
    .usingSecrets(...SQUARE_SECRET_NAMES)
    .usingStrings(...SQUARE_STRING_NAMES)
    .asRoute(updateCraftClubPaymentMethod),

  /** The studio pauses a member's charge. */
  adminPauseCraftClubSubscription: Functions.endpoint
    .requiringRole(Role.Admin)
    .usingSecrets(...SQUARE_SECRET_NAMES)
    .usingStrings(...SQUARE_STRING_NAMES)
    .asRoute(adminPauseCraftClubSubscription),

  /** The studio restarts a paused charge. */
  adminResumeCraftClubSubscription: Functions.endpoint
    .requiringRole(Role.Admin)
    .usingSecrets(...SQUARE_SECRET_NAMES)
    .usingStrings(...SQUARE_STRING_NAMES)
    .asRoute(adminResumeCraftClubSubscription),

  /** The studio cancels for a member, and emails them. */
  adminCancelCraftClubSubscription: Functions.endpoint
    .requiringRole(Role.Admin)
    .usingSecrets(...SQUARE_SECRET_NAMES)
    .usingStrings(...SQUARE_STRING_NAMES)
    .asRoute(adminCancelCraftClubSubscription),
});

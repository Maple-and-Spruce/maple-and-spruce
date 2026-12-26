/**
 * craftClub: Craft Club members and approvals, and the parts of joining and
 * managing a membership that do not touch Square, as one Cloud Function in
 * `maple-core` (ADR-029, #71). Whatever changes a Square subscription is on
 * `craftClubSubscriptions`, in `maple-square`.
 *
 * Three routes are admin-only. The other five are public, because members have
 * no login and call them from the website: joining needs an email Katie has
 * approved, and managing needs the secret from an emailed link. Those that
 * write or send email enforce App Check, and are limited per visitor and
 * address (ADR-037).
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts` reads
 * `requiringRole` off the AST and cannot see through a helper.
 */
import {
  Functions,
  Role,
  codeLookupThrottles,
  emailLinkThrottles,
} from '@maple/firebase/functions';
import { craftClubApi } from '@maple/ts/firebase/api-contract';
import { approveCraftClubMember } from './approve-craft-club-member';
import { checkCraftClubEligibility } from './check-craft-club-eligibility';
import { getCraftClubMembers } from './get-craft-club-members';
import { getCraftClubSubscription } from './get-craft-club-subscription';
import { requestCraftClubAccess } from './request-craft-club-access';
import { requestCraftClubManageLink } from './request-craft-club-manage-link';
import { startCraftClubSession } from './start-craft-club-session';
import { updateCraftClubMember } from './update-craft-club-member';

export const craftClub = Functions.router(craftClubApi, {
  /** Members, optionally of one status. */
  getCraftClubMembers: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(getCraftClubMembers),

  /** Approves an email, or a request already made. */
  approveCraftClubMember: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(approveCraftClubMember),

  /** Notes, contact details or status. Changes our record only, not Square. */
  updateCraftClubMember: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(updateCraftClubMember),

  /** The website's first step: may this email join? */
  checkCraftClubEligibility: Functions.endpoint
    .withAppCheck('monitor')
    .throttling('checkCraftClubEligibility', codeLookupThrottles())
    .asRoute(checkCraftClubEligibility),

  /** Records that someone who is not approved would like to join. */
  requestCraftClubAccess: Functions.endpoint
    .withAppCheck('enforce')
    .throttling('requestCraftClubAccess', emailLinkThrottles())
    .asRoute(requestCraftClubAccess),

  /** Emails a link to manage a membership. Never says who is a member. */
  requestCraftClubManageLink: Functions.endpoint
    .withAppCheck('enforce')
    .throttling('requestCraftClubManageLink', emailLinkThrottles())
    .usingStrings('CRAFT_CLUB_MANAGE_URL')
    .asRoute(requestCraftClubManageLink),

  /** Swaps the emailed link's one-time secret for a short session. */
  startCraftClubSession: Functions.endpoint
    .asRoute(startCraftClubSession),

  /** The membership a session belongs to. */
  getCraftClubSubscription: Functions.endpoint
    .asRoute(getCraftClubSubscription),
});

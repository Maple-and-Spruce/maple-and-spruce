/**
 * classWaitlist: following up with class waitlisters, as one Cloud Function
 * (ADR-029).
 *
 * The older single-purpose waitlist functions (`addToClassWaitlist`,
 * `getClassWaitlist`, `getClassWaitlistCounts`) are still their own
 * functions; new waitlist endpoints belong here.
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts`
 * reads `requiringRole` off the AST and cannot see through a helper.
 */
import {
  Functions,
  Role,
  codeLookupThrottles,
  throwFailedPrecondition,
  throwInvalidArgument,
} from '@maple/firebase/functions';
import { EmailOptOutRepository } from '@maple/firebase/database';
import type {
  GetWaitlistFollowUpsRequest,
  GetWaitlistFollowUpsResponse,
  OptOutOfWaitlistEmailsRequest,
  OptOutOfWaitlistEmailsResponse,
  SendWaitlistFollowUpRequest,
  SendWaitlistFollowUpResponse,
} from '@maple/ts/firebase/api-types';
import { loadMailableFollowUps } from './load-mailable-follow-ups';
import { sendWaitlistFollowUp } from './send-waitlist-follow-up';

export const classWaitlist = Functions.router('classWaitlist', {
  /**
   * Who to tell about which open classes, by category. Still answers when
   * MailerLite is down; the send checks again and is the one that must know.
   */
  getWaitlistFollowUps: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .usingSecrets('MAILERLITE_API_KEY')
    .usingStrings('MAILERLITE_BASE_URL')
    .asRoute<GetWaitlistFollowUpsRequest, GetWaitlistFollowUpsResponse>(
      async (_data, _context, secrets, strings) => ({
        followUps: await loadMailableFollowUps(
          {
            baseUrl: strings.MAILERLITE_BASE_URL,
            apiKey: secrets.MAILERLITE_API_KEY,
          },
          { requireMailerLite: false }
        ),
      })
    ),

  /** Email the ticked people in one category. Admin only: it is marketing. */
  sendWaitlistFollowUp: Functions.endpoint
    .requiringRole([Role.Admin])
    .usingSecrets('MAILERLITE_API_KEY')
    .usingStrings('ADMIN_PORTAL_URL', 'MAILERLITE_BASE_URL')
    .asRoute<SendWaitlistFollowUpRequest, SendWaitlistFollowUpResponse>(
      async (data, _context, secrets, strings) =>
        sendWaitlistFollowUp(data, strings.ADMIN_PORTAL_URL, {
          baseUrl: strings.MAILERLITE_BASE_URL,
          apiKey: secrets.MAILERLITE_API_KEY,
        })
    ),

  /**
   * "Stop these emails", from the link in the email. Public: the link's
   * secret is the key, and all it can do is stop emails to its own address.
   */
  optOutOfWaitlistEmails: Functions.endpoint
    .withAppCheck('monitor')
    .throttling('optOutOfWaitlistEmails', codeLookupThrottles())
    .asRoute<OptOutOfWaitlistEmailsRequest, OptOutOfWaitlistEmailsResponse>(
      async (data) => {
        if (typeof data?.token !== 'string' || !data.token.trim()) {
          throwInvalidArgument('This link is incomplete');
        }
        if (!(await EmailOptOutRepository.optOutByToken(data.token.trim()))) {
          throwFailedPrecondition(
            'This link is not valid. Check that you opened the whole link from your email.'
          );
        }
        return { ok: true };
      }
    ),
});

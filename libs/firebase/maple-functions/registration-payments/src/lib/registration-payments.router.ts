/**
 * registrationPayments: giving back money for a class registration, as one Cloud
 * Function in `maple-square` (ADR-029, #74). Reading and editing registrations
 * is on `registrations`, in `maple-core`.
 *
 * The website's cancel page is here too (`cancelOwnRegistration`): it refunds
 * through Square, so it needs this codebase, and a route costs no new function.
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts` reads
 * `requiringRole` off the AST and cannot see through a helper.
 */
import { Functions, Role, paymentThrottles } from '@maple/firebase/functions';
import { SQUARE_SECRET_NAMES, SQUARE_STRING_NAMES } from '@maple/firebase/square';
import { registrationPaymentsApi } from '@maple/ts/firebase/api-contract';
import { cancelOwnRegistration } from './cancel-own-registration';
import { cancelRegistration } from './cancel-registration';

export const registrationPayments = Functions.router(registrationPaymentsApi, {
  /** Cancels, with a full or partial refund if asked. Also refunds one already cancelled. */
  cancelRegistration: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .usingSecrets(...SQUARE_SECRET_NAMES)
    .usingStrings(...SQUARE_STRING_NAMES)
    .asRoute(cancelRegistration),

  /**
   * Public: a customer cancels their own registration before its free
   * cancellation date, by confirmation number and booking email (#130).
   */
  cancelOwnRegistration: Functions.endpoint
    .withAppCheck('enforce')
    .throttling('cancelOwnRegistration', paymentThrottles('email'))
    .usingSecrets(...SQUARE_SECRET_NAMES)
    .usingStrings(...SQUARE_STRING_NAMES, 'ADMIN_ALERT_EMAIL', 'ADMIN_PORTAL_URL')
    .asRoute(cancelOwnRegistration),
}, {
  // The shared Square bundle takes about 215MB before any request, and running
  // out of memory would cut off a refund partway.
  memory: '512MiB',
});

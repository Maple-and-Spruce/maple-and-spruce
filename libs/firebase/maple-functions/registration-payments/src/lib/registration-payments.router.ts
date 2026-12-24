/**
 * registrationPayments: giving back money for a class registration, as one Cloud
 * Function in `maple-square` (ADR-029, #74). Reading and editing registrations
 * is on `registrations`, in `maple-core`.
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts` reads
 * `requiringRole` off the AST and cannot see through a helper.
 */
import { Functions, Role } from '@maple/firebase/functions';
import { SQUARE_SECRET_NAMES, SQUARE_STRING_NAMES } from '@maple/firebase/square';
import { registrationPaymentsApi } from '@maple/ts/firebase/api-contract';
import { cancelRegistration } from './cancel-registration';

export const registrationPayments = Functions.router(registrationPaymentsApi, {
  /** Cancels, with a full or partial refund if asked. Also refunds one already cancelled. */
  cancelRegistration: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .usingSecrets(...SQUARE_SECRET_NAMES)
    .usingStrings(...SQUARE_STRING_NAMES)
    .asRoute(cancelRegistration),
});

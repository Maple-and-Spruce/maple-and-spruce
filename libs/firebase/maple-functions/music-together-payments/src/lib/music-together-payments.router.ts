/**
 * musicTogetherPayments: cancelling and refunding a Music Together registration,
 * as one Cloud Function in `maple-square` (ADR-029, #75). It holds the
 * credentials of Music Together's own Square account, and not the shop's.
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts` reads
 * `requiringRole` off the AST and cannot see through a helper.
 */
import { Functions, Role } from '@maple/firebase/functions';
import { MT_SQUARE_SECRET_NAMES, MT_SQUARE_STRING_NAMES } from '@maple/firebase/square';
import { musicTogetherPaymentsApi } from '@maple/ts/firebase/api-contract';
import { cancelMusicTogetherRegistration } from './cancel-music-together-registration';

export const musicTogetherPayments = Functions.router(musicTogetherPaymentsApi, {
  /** Cancels, refunds what the policy or the staff member says, and drops payments still to come. */
  cancelMusicTogetherRegistration: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .usingSecrets(...MT_SQUARE_SECRET_NAMES)
    .usingStrings(...MT_SQUARE_STRING_NAMES)
    .asRoute(cancelMusicTogetherRegistration),
});

/**
 * workShifts: staff hours, as one Cloud Function in `maple-square` (ADR-029).
 *
 * The three `My` routes are public. The `/hours` page has no sign-in: every
 * call carries a PIN, and `requirePin` allows only a few wrong ones. They can
 * list, enter, change and delete unapproved shifts, and never see pay.
 *
 * Nothing reaches Square until an admin calls `approveWorkShift`.
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts`
 * reads `requiringRole` off the AST and cannot see through a helper.
 */
import { Functions, Role, codeLookupThrottles } from '@maple/firebase/functions';
import { SQUARE_SECRET_NAMES, SQUARE_STRING_NAMES } from '@maple/firebase/square';
import { workShiftsApi } from '@maple/ts/firebase/api-contract';
import {
  approveWorkShift,
  deleteMyWorkShift,
  deleteWorkShift,
  getMyWorkShifts,
  getWorkShifts,
  getWorkShiftSettings,
  saveMyWorkShift,
  saveWorkShift,
  saveWorkShiftSettings,
} from './work-shifts.handlers';

export const workShifts = Functions.router(
  workShiftsApi,
  {
    // App Check is `monitor`: the page is on the admin app, which does not run it.
    getMyWorkShifts: Functions.endpoint
      .withAppCheck('monitor')
      .throttling('getMyWorkShifts', codeLookupThrottles())
      .asRoute(getMyWorkShifts),

    saveMyWorkShift: Functions.endpoint
      .withAppCheck('monitor')
      .throttling('saveMyWorkShift', codeLookupThrottles())
      .asRoute(saveMyWorkShift),

    deleteMyWorkShift: Functions.endpoint
      .withAppCheck('monitor')
      .throttling('deleteMyWorkShift', codeLookupThrottles())
      .asRoute(deleteMyWorkShift),

    getWorkShifts: Functions.endpoint.requiringRole(Role.Admin).asRoute(getWorkShifts),

    saveWorkShift: Functions.endpoint.requiringRole(Role.Admin).asRoute(saveWorkShift),

    deleteWorkShift: Functions.endpoint.requiringRole(Role.Admin).asRoute(deleteWorkShift),

    /** Makes the Square timecard. Safe to repeat. */
    approveWorkShift: Functions.endpoint
      .requiringRole(Role.Admin)
      .usingSecrets(...SQUARE_SECRET_NAMES)
      .usingStrings(...SQUARE_STRING_NAMES)
      .asRoute(approveWorkShift),

    getWorkShiftSettings: Functions.endpoint
      .requiringRole(Role.Admin)
      .usingSecrets(...SQUARE_SECRET_NAMES)
      .usingStrings(...SQUARE_STRING_NAMES)
      .asRoute(getWorkShiftSettings),

    saveWorkShiftSettings: Functions.endpoint
      .requiringRole(Role.Admin)
      .asRoute(saveWorkShiftSettings),
  },
  // Loading the Square bundle takes about 215MB before any request, and each
  // PIN check hashes with 16MB more, so the default 256MiB runs out in dev.
  { memory: '512MiB', concurrency: 10 }
);

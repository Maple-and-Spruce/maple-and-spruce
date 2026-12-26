/**
 * registrations: who has signed up for a class, for staff, as one Cloud Function
 * in `maple-core` (ADR-029, #74). Admins and clerks can use every route.
 *
 * Cancelling and refunding needs Square, so it is on `registrationPayments`. The
 * website's checkout (`createRegistration`, `createRegistrationCheckoutLink`) and
 * its cancellation request are still functions of their own.
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts` reads
 * `requiringRole` off the AST and cannot see through a helper.
 */
import { Functions, Role } from '@maple/firebase/functions';
import { registrationsApi } from '@maple/ts/firebase/api-contract';
import { getRegistration } from './get-registration';
import { getRegistrationMoveTargets } from './get-registration-move-targets';
import { getRegistrations } from './get-registrations';
import { moveRegistration } from './move-registration';
import { updateRegistration } from './update-registration';

export const registrations = Functions.router(registrationsApi, {
  /** Registrations, optionally by class, status, email or where they came from. */
  getRegistrations: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(getRegistrations),

  /** One registration and its history. */
  getRegistration: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(getRegistration),

  /** Status, contact details or staff notes. Never the customer's own note. */
  updateRegistration: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(updateRegistration),

  /** The classes a registration could move to. */
  getRegistrationMoveTargets: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(getRegistrationMoveTargets),

  /** Move a registration, and its payment, to another class. No money moves. */
  moveRegistration: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(moveRegistration),
});

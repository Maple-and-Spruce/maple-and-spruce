/**
 * etsy: everything staff do with the Etsy shop, as one Cloud Function in
 * `maple-sync` (ADR-029, #70). Every route is admin-only.
 *
 * Deliberately not here:
 * - `importEtsyListings` stays its own function in `maple-square`: it needs
 *   512MiB, nine minutes, and Square's secrets as well as Etsy's.
 * - Etsy templates are on `products`: they are our own records, and need no
 *   Etsy credentials.
 * - `pollEtsyOrdersScheduled` and the two inventory triggers cannot be routes.
 *
 * Each route spells its gate and secrets out in full:
 * `tools/check-callable-roles.ts` reads `requiringRole` off the AST and cannot
 * see through a helper.
 */
import { Functions, Role } from '@maple/firebase/functions';
import { etsyApi } from '@maple/ts/firebase/api-contract';
import { ETSY_SECRET_NAMES, ETSY_STRING_NAMES } from './etsy-client';
import { etsyAuthUrl } from './etsy-auth-url';
import { etsyAuthCallback } from './etsy-auth-callback';
import { getEtsyConnectionStatus } from './get-etsy-connection-status';
import { refreshEtsyShopId } from './refresh-etsy-shop-id';
import { listEtsyListings } from './list-etsy-listings';
import { pushProductToEtsy } from './push-product-to-etsy';
import { updateEtsyListing } from './update-etsy-listing';
import { syncInventoryToEtsy } from './sync-inventory-to-etsy';
import { pollEtsyOrders } from './poll-etsy-orders';

export const etsy = Functions.router(etsyApi, {
  /** The Etsy page to approve the connection on. */
  etsyAuthUrl: Functions.endpoint
    .requiringRole(Role.Admin)
    .usingSecrets(...ETSY_SECRET_NAMES)
    .usingStrings(...ETSY_STRING_NAMES)
    .asRoute(etsyAuthUrl),

  /** Finishes connecting, with the code Etsy sent back. */
  etsyAuthCallback: Functions.endpoint
    .requiringRole(Role.Admin)
    .usingSecrets(...ETSY_SECRET_NAMES)
    .usingStrings(...ETSY_STRING_NAMES)
    .asRoute(etsyAuthCallback),

  /** Whether the shop is connected. Reads only our record. */
  getEtsyConnectionStatus: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(getEtsyConnectionStatus),

  /** Asks Etsy for the shop id again, without reconnecting. */
  refreshEtsyShopId: Functions.endpoint
    .requiringRole(Role.Admin)
    .usingSecrets(...ETSY_SECRET_NAMES)
    .usingStrings(...ETSY_STRING_NAMES)
    .asRoute(refreshEtsyShopId),

  /** The shop's listings, and which are already products. Reads only. */
  listEtsyListings: Functions.endpoint
    .requiringRole(Role.Admin)
    .usingSecrets(...ETSY_SECRET_NAMES)
    .usingStrings(...ETSY_STRING_NAMES)
    .asRoute(listEtsyListings),

  /** A new Etsy listing from a product. */
  pushProductToEtsy: Functions.endpoint
    .requiringRole(Role.Admin)
    .usingSecrets(...ETSY_SECRET_NAMES)
    .usingStrings(...ETSY_STRING_NAMES)
    .asRoute(pushProductToEtsy),

  /** Sends a product's current details to its listing. */
  updateEtsyListing: Functions.endpoint
    .requiringRole(Role.Admin)
    .usingSecrets(...ETSY_SECRET_NAMES)
    .usingStrings(...ETSY_STRING_NAMES)
    .asRoute(updateEtsyListing),

  /** Sends one product's quantities to its listing by hand. */
  syncInventoryToEtsy: Functions.endpoint
    .requiringRole(Role.Admin)
    .usingSecrets(...ETSY_SECRET_NAMES)
    .usingStrings(...ETSY_STRING_NAMES)
    .asRoute(syncInventoryToEtsy),

  /** Records new Etsy sales now. Prod also runs this on a schedule. */
  pollEtsyOrders: Functions.endpoint
    .requiringRole(Role.Admin)
    .usingSecrets(...ETSY_SECRET_NAMES)
    .usingStrings(...ETSY_STRING_NAMES)
    .asRoute(pollEtsyOrders),
});

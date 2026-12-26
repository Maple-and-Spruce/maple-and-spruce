/**
 * syncConflicts: where our products disagree with Square or Etsy, as one Cloud
 * Function in `maple-square` (ADR-029, #69; ADR-012 for how conflicts work).
 * Every route is admin-only.
 *
 * The rest of #69 cannot be routes: everything that writes to Webflow, and the
 * other Square syncs, run on Firestore triggers.
 *
 * Each route spells its gate and secrets out in full:
 * `tools/check-callable-roles.ts` reads `requiringRole` off the AST and cannot
 * see through a helper.
 */
import { Functions, Role } from '@maple/firebase/functions';
import { SyncConflictRepository } from '@maple/firebase/database';
import { syncConflictsApi } from '@maple/ts/firebase/api-contract';
import { detectSyncConflicts } from './detect-sync-conflicts';
import { resolveSyncConflict } from './resolve-sync-conflict';
import { SYNC_SECRET_NAMES, SYNC_STRING_NAMES } from './sync-credentials';

export const syncConflicts = Functions.router(
  syncConflictsApi,
  {
    /** Conflicts, optionally by status, type, system or product. */
    getSyncConflicts: Functions.endpoint
      .requiringRole(Role.Admin)
      .asRoute(async (data) => {
        const conflicts = await SyncConflictRepository.findAll({
          status: data.status,
          type: data.type,
          system: data.system,
          productId: data.productId,
        });

        return { conflicts };
      }),

    /** Counts by status, for the badge in the menu. */
    getSyncConflictSummary: Functions.endpoint
      .requiringRole(Role.Admin)
      .asRoute(async () => {
        const summary = await SyncConflictRepository.getSummary();

        return { summary };
      }),

    /** Compares every linked product with Square and Etsy now. */
    detectSyncConflicts: Functions.endpoint
      .requiringRole(Role.Admin)
      .usingSecrets(...SYNC_SECRET_NAMES)
      .usingStrings(...SYNC_STRING_NAMES)
      .asRoute(detectSyncConflicts),

    /** Settles one: keep ours, take theirs, fixed by hand, or ignore. */
    resolveSyncConflict: Functions.endpoint
      .requiringRole(Role.Admin)
      .usingSecrets(...SYNC_SECRET_NAMES)
      .usingStrings(...SYNC_STRING_NAMES)
      .asRoute(resolveSyncConflict),
  },
  // Detecting holds the whole Square catalog in memory.
  { memory: '512MiB', concurrency: 10 }
);

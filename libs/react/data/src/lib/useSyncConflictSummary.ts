'use client';

import { useQuery } from '@tanstack/react-query';
import type {
  GetSyncConflictSummaryRequest,
  GetSyncConflictSummaryResponse,
} from '@maple/ts/firebase/api-types';
import { callFunction } from './call-route';
import { useRequestState } from './use-request-state';

/** Prefix of every sync conflict query, the counts included. */
export const SYNC_CONFLICTS_KEY = ['syncConflicts'];

/**
 * How many sync conflicts there are by status, for the nav badge, without the
 * full list. The conflicts page shares it, so resolving one updates the badge.
 *
 * @see ADR-012 for sync conflict detection and resolution strategy
 *
 * @param enabled - Pass false to skip fetching (e.g. for non-admin roles
 * — getSyncConflictSummary is admin-only, so fetching would just 403).
 * The state stays 'idle' while disabled and fetches when it flips true.
 */
export function useSyncConflictSummary(enabled = true) {
  const query = useQuery({
    queryKey: [...SYNC_CONFLICTS_KEY, 'summary'],
    queryFn: async () =>
      (
        await callFunction<GetSyncConflictSummaryRequest, GetSyncConflictSummaryResponse>(
          'getSyncConflictSummary', {}
        )
      ).summary,
    enabled,
  });
  return { summaryState: useRequestState(query, 'Failed to fetch sync conflict summary') };
}

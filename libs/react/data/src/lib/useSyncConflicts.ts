'use client';

import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SyncConflict, SyncResolution } from '@maple/ts/domain';
import type { DetectSyncConflictsRequest } from '@maple/ts/firebase/api-types';
import { createClient, syncConflictsApi } from '@maple/ts/firebase/api-contract';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { useRefreshProducts } from './useProducts';
import { SYNC_CONFLICTS_KEY, useSyncConflictSummary } from './useSyncConflictSummary';
import { useActionState, useRequestState } from './use-request-state';

const api = createClient(syncConflictsApi, callRoute);

const LIST_KEY = [...SYNC_CONFLICTS_KEY, 'list'];

/**
 * Sync conflicts between our products and Square or Etsy: the list, the
 * counts, looking for new ones and resolving them.
 *
 * @see ADR-012 for sync conflict detection and resolution strategy
 */
export function useSyncConflicts() {
  const queryClient = useQueryClient();
  const refreshProducts = useRefreshProducts();
  const { summaryState } = useSyncConflictSummary();
  const query = useQuery({
    queryKey: LIST_KEY,
    queryFn: async () => (await api.getSyncConflicts({})).conflicts,
    // Square's webhook and the scheduled checks add conflicts on their own.
    staleTime: 0,
  });

  const resolveConflict = useCallback(
    async (
      conflictId: string,
      resolution: SyncResolution,
      notes?: string
    ): Promise<SyncConflict> => {
      const { conflict } = await api.resolveSyncConflict({ conflictId, resolution, notes });
      cachedList<SyncConflict>(queryClient, LIST_KEY, SYNC_CONFLICTS_KEY).replace(conflict);
      // Resolving can rewrite the product from Square.
      void refreshProducts();
      return conflict;
    },
    [queryClient, refreshProducts]
  );

  const detection = useMutation({
    mutationFn: async (options: DetectSyncConflictsRequest) => {
      const { detected, updated } = await api.detectSyncConflicts(options);
      return { detected, updated };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: SYNC_CONFLICTS_KEY }),
  });
  const { mutateAsync: detect } = detection;

  return {
    conflictsState: useRequestState(query, 'Failed to fetch sync conflicts'),
    summaryState,
    detectingState: useActionState(detection, 'Failed to detect sync conflicts'),
    resolveConflict,
    /** Looks for conflicts now; the list is up to date when it resolves. */
    detectConflicts: useCallback(
      (options: DetectSyncConflictsRequest = {}) => detect(options),
      [detect]
    ),
  };
}

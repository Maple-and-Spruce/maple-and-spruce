'use client';

import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SyncConflict, SyncResolution } from '@maple/ts/domain';
import type {
  GetSyncConflictsRequest,
  GetSyncConflictsResponse,
  ResolveSyncConflictRequest,
  ResolveSyncConflictResponse,
  DetectSyncConflictsRequest,
  DetectSyncConflictsResponse,
} from '@maple/ts/firebase/api-types';
import { cachedList } from './cached-list';
import { callFunction } from './call-route';
import { useRefreshProducts } from './useProducts';
import { SYNC_CONFLICTS_KEY, useSyncConflictSummary } from './useSyncConflictSummary';
import { useActionState, useRequestState } from './use-request-state';

const LIST_KEY = [...SYNC_CONFLICTS_KEY, 'list'];

/** Callables serialise Dates to ISO strings; bring them back. */
function hydrate(conflict: SyncConflict): SyncConflict {
  return {
    ...conflict,
    detectedAt: new Date(conflict.detectedAt),
    resolvedAt: conflict.resolvedAt ? new Date(conflict.resolvedAt) : undefined,
  };
}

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
    queryFn: async () =>
      (
        await callFunction<GetSyncConflictsRequest, GetSyncConflictsResponse>(
          'getSyncConflicts', {}
        )
      ).conflicts.map(hydrate),
    // Square's webhook and the scheduled checks add conflicts on their own.
    staleTime: 0,
  });

  const resolveConflict = useCallback(
    async (
      conflictId: string,
      resolution: SyncResolution,
      notes?: string
    ): Promise<SyncConflict> => {
      const response = await callFunction<
        ResolveSyncConflictRequest,
        ResolveSyncConflictResponse
      >('resolveSyncConflict', { conflictId, resolution, notes });
      const conflict = hydrate(response.conflict);
      cachedList<SyncConflict>(queryClient, LIST_KEY, SYNC_CONFLICTS_KEY).replace(conflict);
      // Resolving can rewrite the product from Square.
      void refreshProducts();
      return conflict;
    },
    [queryClient, refreshProducts]
  );

  const detection = useMutation({
    mutationFn: async (options: DetectSyncConflictsRequest) => {
      const { detected, updated } = await callFunction<
        DetectSyncConflictsRequest,
        DetectSyncConflictsResponse
      >('detectSyncConflicts', options);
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

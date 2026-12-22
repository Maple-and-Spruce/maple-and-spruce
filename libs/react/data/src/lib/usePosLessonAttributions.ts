'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { PosLessonAttribution } from '@maple/ts/domain';
import type {
  GetPosLessonAttributionsRequest,
  GetPosLessonAttributionsResponse,
  PosLessonResolution,
  ResolvePosLessonAttributionRequest,
  ResolvePosLessonAttributionResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useConfirmedRequestState } from './use-request-state';
import { usePosLessonAttributionSummary } from './usePosLessonAttributionSummary';

const ATTRIBUTIONS_KEY = ['posLessonAttributions', 'list'];

/**
 * Hook for the POS lesson attribution review queue (legacy #628): list + resolve
 * (attribute to a student, or dismiss), plus a status summary for the badge.
 *
 * Confirmed: attributing a sale settles an invoice, so a sale somebody already
 * resolved must not be offered again.
 */
export function usePosLessonAttributions() {
  const queryClient = useQueryClient();
  const { summaryState, fetchSummary } = usePosLessonAttributionSummary();
  const query = useQuery({
    queryKey: ATTRIBUTIONS_KEY,
    queryFn: async () =>
      (
        await callRoute<GetPosLessonAttributionsRequest, GetPosLessonAttributionsResponse>(
          'lessons', 'getPosLessonAttributions', {}
        )
      ).attributions,
    // The register adds them.
    staleTime: 0,
  });

  const resolveAttribution = useCallback(
    async (
      attributionId: string,
      action: PosLessonResolution,
      opts?: { studentId?: string; notes?: string }
    ): Promise<PosLessonAttribution> => {
      const { attribution } = await callRoute<
        ResolvePosLessonAttributionRequest,
        ResolvePosLessonAttributionResponse
      >('lessons', 'resolvePosLessonAttribution', {
        attributionId,
        action,
        studentId: opts?.studentId,
        notes: opts?.notes,
      });
      // An older load still on its way must not undo this.
      await queryClient.cancelQueries({ queryKey: ATTRIBUTIONS_KEY });
      queryClient.setQueryData<PosLessonAttribution[]>(ATTRIBUTIONS_KEY, (list) =>
        list?.map((a) => (a.id === attribution.id ? attribution : a))
      );
      void fetchSummary();
      return attribution;
    },
    [queryClient, fetchSummary]
  );

  return {
    attributionsState: useConfirmedRequestState(query, 'Failed to fetch attributions'),
    summaryState,
    resolveAttribution,
  };
}

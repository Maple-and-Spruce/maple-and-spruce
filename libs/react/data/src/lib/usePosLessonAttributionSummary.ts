'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient, lessonsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const api = createClient(lessonsApi, callRoute);

const SUMMARY_KEY = ['posLessonAttributions', 'summary'];

/**
 * How many POS lesson sales are waiting to be matched to a student. The nav
 * badge and the POS Lessons page share it, so resolving one updates both.
 *
 * @param enabled - Pass false to skip fetching (getPosLessonAttributionSummary
 * is admin-only, so a non-admin fetch would just 403).
 */
export function usePosLessonAttributionSummary(enabled = true) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: SUMMARY_KEY,
    queryFn: async () => (await api.getPosLessonAttributionSummary({})).summary,
    enabled,
  });
  return {
    summaryState: useRequestState(query, 'Failed to fetch summary'),
    fetchSummary: useCallback(
      () => queryClient.invalidateQueries({ queryKey: SUMMARY_KEY }),
      [queryClient]
    ),
  };
}

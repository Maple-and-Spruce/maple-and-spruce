'use client';

import { useQuery } from '@tanstack/react-query';
import { createClient, lessonsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { LESSONS_KEY } from './lesson-keys';
import { today } from './today';
import { useRequestState } from './use-request-state';

const api = createClient(lessonsApi, callRoute);

/**
 * Every teacher's lessons for today (#235), for the admin Home dashboard.
 * Admin-only server-side, so mount it with `enabled` false for anyone else —
 * a clerk's dashboard shows classes only and never calls this.
 */
export function useStudioDay(enabled = true) {
  const { key, from, to } = today();
  const query = useQuery({
    queryKey: [...LESSONS_KEY, 'studioDay', key],
    queryFn: () => api.getStudioDay({ from, to }),
    enabled,
    staleTime: 0,
  });
  return { dayState: useRequestState(query, 'Failed to fetch') };
}

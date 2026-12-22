'use client';

import { useQuery } from '@tanstack/react-query';
import { addLocalDays } from '@maple/ts/domain';
import type {
  GetMyWeekRequest,
  GetMyWeekResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { LESSONS_KEY } from './lesson-keys';
import { useRequestState } from './use-request-state';

/**
 * The teacher "My Week" tab (legacy #685): the signed-in teacher's commitments
 * + blocks for the week starting at `weekStart` (a local Sunday 00:00).
 */
export function useMyWeek(weekStart: Date) {
  const startMs = weekStart.getTime();
  const query = useQuery({
    queryKey: [...LESSONS_KEY, 'myWeek', startMs],
    queryFn: () =>
      callRoute<GetMyWeekRequest, GetMyWeekResponse>('lessons', 'getMyWeek', {
        from: new Date(startMs).toISOString(),
        to: addLocalDays(new Date(startMs), 7).toISOString(),
      }),
    staleTime: 0,
  });
  return { weekState: useRequestState(query, 'Failed to fetch') };
}

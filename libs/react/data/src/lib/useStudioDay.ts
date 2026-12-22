'use client';

import { useQuery } from '@tanstack/react-query';
import type {
  GetStudioDayRequest,
  GetStudioDayResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { LESSONS_KEY } from './lesson-keys';
import { today } from './today';
import { useRequestState } from './use-request-state';

/** The wire carries dates as ISO strings; give the lessons real Dates back. */
function hydrateStudioDay(data: GetStudioDayResponse): GetStudioDayResponse {
  return {
    lessons: data.lessons.map((entry) => ({
      ...entry,
      lesson: {
        ...entry.lesson,
        scheduledAt: new Date(entry.lesson.scheduledAt),
        createdAt: new Date(entry.lesson.createdAt),
        updatedAt: new Date(entry.lesson.updatedAt),
      },
    })),
  };
}

/**
 * Every teacher's lessons for today (#235), for the admin Home dashboard.
 * Admin-only server-side, so mount it with `enabled` false for anyone else —
 * a clerk's dashboard shows classes only and never calls this.
 */
export function useStudioDay(enabled = true) {
  const { key, from, to } = today();
  const query = useQuery({
    queryKey: [...LESSONS_KEY, 'studioDay', key],
    queryFn: async () =>
      hydrateStudioDay(
        await callRoute<GetStudioDayRequest, GetStudioDayResponse>(
          'lessons', 'getStudioDay', { from, to }
        )
      ),
    enabled,
    staleTime: 0,
  });
  return { dayState: useRequestState(query, 'Failed to fetch') };
}

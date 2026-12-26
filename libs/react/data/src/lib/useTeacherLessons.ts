'use client';

import { useQuery } from '@tanstack/react-query';
import { createClient, lessonsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { LESSONS_KEY } from './lesson-keys';
import { useConfirmedRequestState } from './use-request-state';
import { localDayKey } from './useRoomSchedule';

const api = createClient(lessonsApi, callRoute);

/**
 * One teacher's lessons, with every student, on the days being booked: from the
 * first of `dates` to the last. Idle until there is a teacher and a real date.
 *
 * For deciding whether the teacher is free, so an earlier answer is never shown
 * while checking.
 */
export function useTeacherLessons(teacherId: string, dates: Date[]) {
  const times = dates.map((d) => d.getTime()).filter((t) => !Number.isNaN(t));
  const from = new Date(Math.min(...times));
  from.setHours(0, 0, 0, 0);
  const to = new Date(Math.max(...times));
  to.setHours(23, 59, 59, 999);

  const query = useQuery({
    // By day, so nudging the picked time does not ask again.
    queryKey: [...LESSONS_KEY, 'teacher', teacherId, localDayKey(from), localDayKey(to)],
    queryFn: async () =>
      (
        await api.getLessons({
          teacherId,
          from: from.toISOString(),
          to: to.toISOString(),
        })
      ).lessons,
    enabled: Boolean(teacherId) && times.length > 0,
    staleTime: 0,
    gcTime: 0,
  });
  return {
    teacherLessonsState: useConfirmedRequestState(
      query,
      "Failed to fetch the teacher's lessons"
    ),
  };
}

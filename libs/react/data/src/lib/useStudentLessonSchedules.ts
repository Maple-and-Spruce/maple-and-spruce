'use client';

import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateStudentLessonScheduleInput,
  StudentLessonSchedule,
} from '@maple/ts/domain';
import type {
  GetStudentLessonSchedulesRequest,
  UpdateStudentLessonScheduleRequest,
} from '@maple/ts/firebase/api-types';
import { createClient, lessonsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useConfirmedRequestState, useRequestState } from './use-request-state';

const api = createClient(lessonsApi, callRoute);

const SCHEDULES_KEY = ['lessonSchedules'];

async function fetchSchedules(
  scope: GetStudentLessonSchedulesRequest
): Promise<StudentLessonSchedule[]> {
  const { schedules } = await api.getStudentLessonSchedules(scope);
  return schedules ?? [];
}

/**
 * A student's standing arrangements (legacy #797).
 *
 * `pendingId` is per-schedule, so saving one does not freeze the others — the
 * pattern from legacy #805.
 */
export function useStudentLessonSchedules(studentId?: string) {
  const queryClient = useQueryClient();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: [...SCHEDULES_KEY, { studentId }],
    queryFn: () => fetchSchedules({ studentId }),
    enabled: !!studentId,
    staleTime: 0,
  });

  /** Runs one save, marked pending until the refreshed list is in. */
  const save = useCallback(
    async (id: string, call: () => Promise<unknown>): Promise<void> => {
      setPendingId(id);
      try {
        await call();
        await queryClient.invalidateQueries({ queryKey: SCHEDULES_KEY });
      } finally {
        setPendingId(null);
      }
    },
    [queryClient]
  );

  return {
    // Confirmed: it decides which lessons are booked and paid for.
    schedulesState: useConfirmedRequestState(query, 'Could not load the standing schedule'),
    createSchedule: useCallback(
      (input: CreateStudentLessonScheduleInput) =>
        save('new', () =>
          api.createStudentLessonSchedule(input)
        ),
      [save]
    ),
    updateSchedule: useCallback(
      (input: UpdateStudentLessonScheduleRequest) =>
        save(input.id, () =>
          api.updateStudentLessonSchedule(input)
        ),
      [save]
    ),
    pendingId,
  };
}

/**
 * Every standing arrangement, optionally scoped to one teacher.
 *
 * Separate from `useStudentLessonSchedules`, which is per-student and stays
 * idle without one. The day column (legacy #838) needs the whole day rather than one
 * student's slice, and read-only — booking happens through the arrangement
 * hook on a student's page.
 */
export function useAllStudentLessonSchedules(teacherId?: string) {
  const query = useQuery({
    queryKey: [...SCHEDULES_KEY, 'all', { teacherId }],
    queryFn: () => fetchSchedules(teacherId ? { teacherId } : {}),
    staleTime: 0,
  });
  return { schedulesState: useRequestState(query, 'Could not load standing schedules') };
}

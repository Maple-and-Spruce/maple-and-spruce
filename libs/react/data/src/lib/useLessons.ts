'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Lesson, UpdateLessonInput } from '@maple/ts/domain';
import type {
  GetLessonsRequest,
  GetLessonsResponse,
  CreateLessonRequest,
  CreateLessonResponse,
  CreateLessonSeriesRequest,
  CreateLessonSeriesResponse,
  UpdateLessonRequest,
  UpdateLessonResponse,
  DeleteLessonRequest,
  DeleteLessonResponse,
  PushLessonsBackRequest,
  PushLessonsBackResponse,
  RescheduleLessonWithCreditRequest,
  RescheduleLessonWithCreditResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { refreshLessons, LESSONS_KEY } from './lesson-keys';
import { useConfirmedRequestState } from './use-request-state';

export interface UseLessonsOptions {
  /** If provided, scopes the list to a single student. */
  studentId?: string;
}

/**
 * Coerce a lesson's date fields back to Date instances. Cloud functions
 * return them as ISO strings in the JSON response.
 */
function hydrateLesson(lesson: Lesson): Lesson {
  return {
    ...lesson,
    scheduledAt: new Date(lesson.scheduledAt),
    createdAt: new Date(lesson.createdAt),
    updatedAt: new Date(lesson.updatedAt),
  };
}

const byTime = (a: Lesson, b: Lesson) =>
  a.scheduledAt.getTime() - b.scheduledAt.getTime();

const sortByTime = (lessons: Lesson[]): Lesson[] => [...lessons].sort(byTime);

/** `lessons` with each changed one swapped in, and any new ones added. */
function merge(lessons: Lesson[], changed: Lesson[]): Lesson[] {
  const ids = new Set(changed.map((l) => l.id));
  return [...lessons.filter((l) => !ids.has(l.id)), ...changed];
}

/**
 * Hook for managing music lessons (CRUD + recurring series).
 *
 * Pass `{ studentId }` to scope the list to a student's lessons (student
 * detail page). Omit for the global list.
 *
 * The list is confirmed, never remembered: it decides which lessons a family
 * is about to pay for. No write here is retried or shown before the server
 * accepts it.
 */
export function useLessons({ studentId }: UseLessonsOptions = {}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...LESSONS_KEY, 'list', { studentId }],
    queryFn: async () =>
      (
        await callRoute<GetLessonsRequest, GetLessonsResponse>(
          'lessons', 'getLessons', { studentId }
        )
      ).lessons.map(hydrateLesson),
    select: sortByTime,
    staleTime: 0,
  });

  const writes = useMemo(() => {
    const key = [...LESSONS_KEY, 'list', { studentId }];
    /** Shows what the server saved, then refreshes everything showing lessons. */
    const saved = (edit: (lessons: Lesson[]) => Lesson[]) => {
      queryClient.setQueryData<Lesson[]>(key, (lessons) => lessons && edit(lessons));
      void refreshLessons(queryClient);
    };

    return {
      /** Reloads the list; resolves when it has. */
      fetchLessons: () => queryClient.invalidateQueries({ queryKey: key }),

      // The request, not just the domain input: it may carry a blockStrategy
      // for a lesson no existing block covers (legacy #835).
      createLesson: async (input: CreateLessonRequest): Promise<Lesson> => {
        const result = await callRoute<CreateLessonRequest, CreateLessonResponse>(
          'lessons', 'createLesson', input
        );
        const lesson = hydrateLesson(result.lesson);
        saved((lessons) => merge(lessons, [lesson]));
        return lesson;
      },

      createLessonSeries: async (
        input: CreateLessonSeriesRequest
      ): Promise<{ lessons: Lesson[]; seriesId: string }> => {
        const result = await callRoute<
          CreateLessonSeriesRequest,
          CreateLessonSeriesResponse
        >('lessons', 'createLessonSeries', input);
        const created = result.lessons.map(hydrateLesson);
        saved((lessons) => merge(lessons, created));
        return { lessons: created, seriesId: result.seriesId };
      },

      updateLesson: async (input: UpdateLessonInput): Promise<Lesson> => {
        const result = await callRoute<UpdateLessonRequest, UpdateLessonResponse>(
          'lessons', 'updateLesson', input
        );
        const lesson = hydrateLesson(result.lesson);
        saved((lessons) => merge(lessons, [lesson]));
        return lesson;
      },

      deleteLesson: async (id: string): Promise<void> => {
        await callRoute<DeleteLessonRequest, DeleteLessonResponse>(
          'lessons', 'deleteLesson', { id }
        );
        saved((lessons) => lessons.filter((l) => l.id !== id));
      },

      /**
       * Cancel a lesson and book its replacement, moving its payment over (#209).
       * Charges and invoices change too, so the caller refetches those.
       */
      rescheduleLessonWithCredit: async (
        input: RescheduleLessonWithCreditRequest
      ): Promise<RescheduleLessonWithCreditResponse> => {
        const result = await callRoute<
          RescheduleLessonWithCreditRequest,
          RescheduleLessonWithCreditResponse
        >('lessons', 'rescheduleLessonWithCredit', input);
        const cancelled = hydrateLesson(result.cancelled);
        const replacement = hydrateLesson(result.replacement);
        saved((lessons) => merge(lessons, [cancelled, replacement]));
        return { ...result, cancelled, replacement };
      },

      /**
       * Push a lesson and every later one of the student's back a week, together.
       * Payments stay with the lessons, so only the lessons change.
       */
      pushLessonsBack: async (lessonId: string, weeks = 1): Promise<Lesson[]> => {
        const result = await callRoute<PushLessonsBackRequest, PushLessonsBackResponse>(
          'lessons', 'pushLessonsBack', { lessonId, weeks }
        );
        const moved = result.lessons.map(hydrateLesson);
        saved((lessons) => merge(lessons, moved));
        return moved;
      },
    };
  }, [queryClient, studentId]);

  return {
    lessonsState: useConfirmedRequestState(query, 'Failed to fetch lessons'),
    ...writes,
  };
}

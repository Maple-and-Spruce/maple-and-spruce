'use client';

import { useState, useCallback, useEffect } from 'react';
import { httpsCallableFromURL } from 'firebase/functions';
import {
  getMapleFunctions,
  routerCallableUrl,
} from '@maple/ts/firebase/firebase-config';
import type {
  Lesson,
  UpdateLessonInput,
  RequestState,
} from '@maple/ts/domain';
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
import { errorMessageFor } from '@maple/ts/domain';

export interface UseLessonsOptions {
  /** If provided, scopes the list to a single student. */
  studentId?: string;
  /** Autofetch on mount. Defaults to true. */
  autoFetch?: boolean;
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

/**
 * Hook for managing music lessons (CRUD + recurring series).
 *
 * Pass `{ studentId }` to scope the list to a student's lessons (student
 * detail page). Omit for the global list.
 */
export function useLessons({
  studentId,
  autoFetch = true,
}: UseLessonsOptions = {}) {
  const [lessonsState, setLessonsState] = useState<RequestState<Lesson[]>>({
    status: 'idle',
  });

  const fetchLessons = useCallback(async () => {
    setLessonsState({ status: 'loading' });

    try {
      const functions = getMapleFunctions();
      const getLessons = httpsCallableFromURL<GetLessonsRequest, GetLessonsResponse>(
        functions,
        routerCallableUrl('lessons', 'getLessons')
      );

      const result = await getLessons({ studentId });
      setLessonsState({
        status: 'success',
        data: result.data.lessons.map(hydrateLesson),
      });
    } catch (error) {
      console.error('Failed to fetch lessons:', error);
      setLessonsState({
        status: 'error',
        error:
          errorMessageFor(error, 'Failed to fetch lessons'),
      });
    }
  }, [studentId]);

  const createLesson = useCallback(
    async (
      // The request, not just the domain input: it may carry a blockStrategy
      // for a lesson no existing block covers (legacy #835).
      input: CreateLessonRequest
    ): Promise<Lesson> => {
      const functions = getMapleFunctions();
      const create = httpsCallableFromURL<
        CreateLessonRequest,
        CreateLessonResponse
      >(functions, routerCallableUrl('lessons', 'createLesson'));

      const result = await create(input);
      const lesson = hydrateLesson(result.data.lesson);

      setLessonsState((prev) => {
        if (prev.status !== 'success') return prev;
        const newData = [...prev.data, lesson].sort(
          (a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime()
        );
        return { ...prev, data: newData };
      });

      return lesson;
    },
    []
  );

  const createLessonSeries = useCallback(
    async (
      // The request, not just the domain input: it may carry a blockStrategy
      // for lessons that no existing block covers (legacy #835).
      input: CreateLessonSeriesRequest
    ): Promise<{ lessons: Lesson[]; seriesId: string }> => {
      const functions = getMapleFunctions();
      const create = httpsCallableFromURL<
        CreateLessonSeriesRequest,
        CreateLessonSeriesResponse
      >(functions, routerCallableUrl('lessons', 'createLessonSeries'));

      const result = await create(input);
      const lessons = result.data.lessons.map(hydrateLesson);

      setLessonsState((prev) => {
        if (prev.status !== 'success') return prev;
        const newData = [...prev.data, ...lessons].sort(
          (a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime()
        );
        return { ...prev, data: newData };
      });

      return { lessons, seriesId: result.data.seriesId };
    },
    []
  );

  const updateLesson = useCallback(
    async (input: UpdateLessonInput): Promise<Lesson> => {
      const functions = getMapleFunctions();
      const update = httpsCallableFromURL<
        UpdateLessonRequest,
        UpdateLessonResponse
      >(functions, routerCallableUrl('lessons', 'updateLesson'));

      const result = await update(input);
      const lesson = hydrateLesson(result.data.lesson);

      setLessonsState((prev) => {
        if (prev.status !== 'success') return prev;
        const newData = prev.data
          .map((l) => (l.id === lesson.id ? lesson : l))
          .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
        return { ...prev, data: newData };
      });

      return lesson;
    },
    []
  );

  const deleteLesson = useCallback(async (id: string): Promise<void> => {
    const functions = getMapleFunctions();
    const del = httpsCallableFromURL<DeleteLessonRequest, DeleteLessonResponse>(
      functions,
      routerCallableUrl('lessons', 'deleteLesson')
    );

    await del({ id });

    setLessonsState((prev) => {
      if (prev.status !== 'success') return prev;
      return { ...prev, data: prev.data.filter((l) => l.id !== id) };
    });
  }, []);

  /**
   * Cancel a lesson and book its replacement, moving its payment over (#209).
   * Charges and invoices change too, so the caller refetches those.
   */
  const rescheduleLessonWithCredit = useCallback(
    async (
      input: RescheduleLessonWithCreditRequest
    ): Promise<RescheduleLessonWithCreditResponse> => {
      const functions = getMapleFunctions();
      const reschedule = httpsCallableFromURL<
        RescheduleLessonWithCreditRequest,
        RescheduleLessonWithCreditResponse
      >(functions, routerCallableUrl('lessons', 'rescheduleLessonWithCredit'));
      const result = await reschedule(input);
      const cancelled = hydrateLesson(result.data.cancelled);
      const replacement = hydrateLesson(result.data.replacement);
      setLessonsState((prev) => {
        if (prev.status !== 'success') return prev;
        const newData = [
          ...prev.data.filter(
            (l) => l.id !== cancelled.id && l.id !== replacement.id
          ),
          cancelled,
          replacement,
        ].sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
        return { ...prev, data: newData };
      });
      return { ...result.data, cancelled, replacement };
    },
    []
  );

  /**
   * Push a lesson and every later one of the student's back a week, together.
   * Payments stay with the lessons, so only the lessons change.
   */
  const pushLessonsBack = useCallback(
    async (lessonId: string, weeks = 1): Promise<Lesson[]> => {
      const functions = getMapleFunctions();
      const push = httpsCallableFromURL<
        PushLessonsBackRequest,
        PushLessonsBackResponse
      >(functions, routerCallableUrl('lessons', 'pushLessonsBack'));
      const result = await push({ lessonId, weeks });
      const moved = result.data.lessons.map(hydrateLesson);
      const byId = new Map(moved.map((l) => [l.id, l]));
      setLessonsState((prev) => {
        if (prev.status !== 'success') return prev;
        const newData = prev.data
          .map((l) => byId.get(l.id) ?? l)
          .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime());
        return { ...prev, data: newData };
      });
      return moved;
    },
    []
  );

  useEffect(() => {
    if (autoFetch) {
      fetchLessons();
    }
  }, [fetchLessons, autoFetch]);

  return {
    lessonsState,
    fetchLessons,
    createLesson,
    createLessonSeries,
    updateLesson,
    deleteLesson,
    rescheduleLessonWithCredit,
    pushLessonsBack,
  };
}

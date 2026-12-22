'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Class,
  CreateClassInput,
  UpdateClassInput,
  ClassStatus,
} from '@maple/ts/domain';
import type {
  GetClassesRequest,
  GetClassesResponse,
  CreateClassRequest,
  CreateClassResponse,
  UpdateClassRequest,
  UpdateClassResponse,
  DeleteClassRequest,
  DeleteClassResponse,
  DuplicateClassRequest,
  DuplicateClassResponse,
} from '@maple/ts/firebase/api-types';
import { cachedList } from './cached-list';
import { callFunction } from './call-route';
import { useRequestState } from './use-request-state';

/**
 * Filters for fetching classes
 */
export interface UseClassesFilters {
  status?: ClassStatus;
  categoryId?: string;
  instructorId?: string;
  upcoming?: boolean;
}

const CLASSES_KEY = ['classes'];

const firstSession = (c: Class): number =>
  new Date(c.sessions?.[0]?.dateTime ?? 0).getTime();

/** Soonest first. */
const sortByFirstSession = (classes: Class[]): Class[] =>
  [...classes].sort((a, b) => firstSession(a) - firstSession(b));

/** Classes matching the filters, and the calls that change them. */
export function useClasses(filters?: UseClassesFilters) {
  const status = filters?.status;
  const categoryId = filters?.categoryId;
  const instructorId = filters?.instructorId;
  const upcoming = filters?.upcoming;

  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...CLASSES_KEY, { status, categoryId, instructorId, upcoming }],
    queryFn: async () =>
      (
        await callFunction<GetClassesRequest, GetClassesResponse>('getClasses', {
          status, categoryId, instructorId, upcoming,
        })
      ).classes,
    select: sortByFirstSession,
  });

  const writes = useMemo(() => {
    const list = cachedList<Class>(
      queryClient,
      [...CLASSES_KEY, { status, categoryId, instructorId, upcoming }],
      CLASSES_KEY
    );
    return {
      createClass: async (input: CreateClassInput): Promise<Class> => {
        const { class: created } = await callFunction<CreateClassRequest, CreateClassResponse>(
          'createClass', input
        );
        list.add(created);
        return created;
      },
      updateClass: async (input: UpdateClassInput): Promise<Class> => {
        const { class: updated } = await callFunction<UpdateClassRequest, UpdateClassResponse>(
          'updateClass', input
        );
        list.replace(updated);
        return updated;
      },
      duplicateClass: async (sourceClassId: string): Promise<Class> => {
        const { class: copy } = await callFunction<
          DuplicateClassRequest,
          DuplicateClassResponse
        >('duplicateClass', { sourceClassId });
        list.add(copy);
        return copy;
      },
      deleteClass: async (id: string): Promise<void> => {
        await callFunction<DeleteClassRequest, DeleteClassResponse>('deleteClass', { id });
        list.remove(id);
      },
    };
  }, [queryClient, status, categoryId, instructorId, upcoming]);

  return { classesState: useRequestState(query, 'Failed to fetch classes'), ...writes };
}

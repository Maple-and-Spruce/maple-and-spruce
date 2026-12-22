'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Instructor, CreateInstructorInput } from '@maple/ts/domain';
import type {
  GetInstructorsRequest,
  GetInstructorsResponse,
  CreateInstructorRequest,
  CreateInstructorResponse,
  UpdateInstructorRequest,
  UpdateInstructorResponse,
  DeleteInstructorRequest,
  DeleteInstructorResponse,
} from '@maple/ts/firebase/api-types';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const INSTRUCTORS_KEY = ['instructors'];

const sortByName = (instructors: Instructor[]): Instructor[] =>
  [...instructors].sort((a, b) => a.name.localeCompare(b.name));

/** Instructors, by name, and their create, update and delete calls. */
export function useInstructors() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: INSTRUCTORS_KEY,
    queryFn: async () =>
      (
        await callRoute<GetInstructorsRequest, GetInstructorsResponse>(
          'instructors', 'getInstructors', {}
        )
      ).instructors,
    select: sortByName,
  });

  const writes = useMemo(() => {
    const list = cachedList<Instructor>(queryClient, INSTRUCTORS_KEY);
    return {
      createInstructor: async (input: CreateInstructorInput): Promise<Instructor> => {
        const { instructor } = await callRoute<CreateInstructorRequest, CreateInstructorResponse>(
          'instructors', 'createInstructor', input
        );
        list.add(instructor);
        return instructor;
      },
      // UpdateInstructorRequest (not ...Input) so callers can pass uid: null to
      // unlink a portal login (#49 phase 2).
      updateInstructor: async (input: UpdateInstructorRequest): Promise<Instructor> => {
        const { instructor } = await callRoute<UpdateInstructorRequest, UpdateInstructorResponse>(
          'instructors', 'updateInstructor', input
        );
        list.replace(instructor);
        return instructor;
      },
      deleteInstructor: async (id: string): Promise<void> => {
        await callRoute<DeleteInstructorRequest, DeleteInstructorResponse>(
          'instructors', 'deleteInstructor', { id }
        );
        list.remove(id);
      },
    };
  }, [queryClient]);

  return {
    instructorsState: useRequestState(query, 'Failed to fetch instructors'),
    ...writes,
  };
}

'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Student,
  CreateStudentInput,
  UpdateStudentInput,
} from '@maple/ts/domain';
import type {
  GetStudentsRequest,
  GetStudentsResponse,
  CreateStudentRequest,
  CreateStudentResponse,
  UpdateStudentRequest,
  UpdateStudentResponse,
  DeleteStudentRequest,
  DeleteStudentResponse,
} from '@maple/ts/firebase/api-types';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { useConfirmedRequestState, useRequestState } from './use-request-state';

const STUDENTS_KEY = ['students'];

const sortByName = (students: Student[]): Student[] =>
  [...students].sort((a, b) => a.name.localeCompare(b.name));

export interface UseStudentsOptions {
  /**
   * Wait for the server instead of showing remembered students. Use it where
   * a student's rate or card decides what they pay: invoices are priced in
   * the browser from the student's rate.
   */
  confirmed?: boolean;
}

/** Music lesson students, by name, and the calls that change them. */
export function useStudents({ confirmed = false }: UseStudentsOptions = {}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: STUDENTS_KEY,
    queryFn: async () =>
      (await callRoute<GetStudentsRequest, GetStudentsResponse>('people', 'getStudents', {}))
        .students,
    select: sortByName,
    // A card can be linked from elsewhere, and having one decides what the
    // lesson pages offer.
    staleTime: 0,
  });

  const writes = useMemo(() => {
    const list = cachedList<Student>(queryClient, STUDENTS_KEY);
    return {
      fetchStudents: list.reload,
      createStudent: async (input: CreateStudentInput): Promise<Student> => {
        const { student } = await callRoute<CreateStudentRequest, CreateStudentResponse>(
          'people', 'createStudent', input
        );
        list.add(student);
        return student;
      },
      updateStudent: async (input: UpdateStudentInput): Promise<Student> => {
        const { student } = await callRoute<UpdateStudentRequest, UpdateStudentResponse>(
          'people', 'updateStudent', input
        );
        list.replace(student);
        return student;
      },
      deleteStudent: async (id: string): Promise<void> => {
        await callRoute<DeleteStudentRequest, DeleteStudentResponse>(
          'people', 'deleteStudent', { id }
        );
        list.remove(id);
      },
    };
  }, [queryClient]);

  const remembered = useRequestState(query, 'Failed to fetch students');
  const fresh = useConfirmedRequestState(query, 'Failed to fetch students');
  return { studentsState: confirmed ? fresh : remembered, ...writes };
}

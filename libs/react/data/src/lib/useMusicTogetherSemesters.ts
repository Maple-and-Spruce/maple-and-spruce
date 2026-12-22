'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { cachedList } from './cached-list';
import { callFunction } from './call-route';
import { MT_SEMESTERS_KEY } from './music-together-keys';
import { useRequestState } from './use-request-state';
import {
  mtSemesterSortValue,
  type MusicTogetherSemester,
  type CreateMusicTogetherSemesterInput,
  type UpdateMusicTogetherSemesterInput,
} from '@maple/ts/domain';
import type {
  GetMusicTogetherSemestersRequest,
  GetMusicTogetherSemestersResponse,
  CreateMusicTogetherSemesterRequest,
  CreateMusicTogetherSemesterResponse,
  UpdateMusicTogetherSemesterRequest,
  UpdateMusicTogetherSemesterResponse,
} from '@maple/ts/firebase/api-types';

/** Hydrate ISO date strings (callable serialization) back into Dates. */
function hydrateSemester(
  semester: MusicTogetherSemester
): MusicTogetherSemester {
  return {
    ...semester,
    startDate: semester.startDate ? new Date(semester.startDate) : undefined,
    endDate: semester.endDate ? new Date(semester.endDate) : undefined,
    enrollmentOpensAt: semester.enrollmentOpensAt
      ? new Date(semester.enrollmentOpensAt)
      : undefined,
    breaks: semester.breaks?.map((b) => ({
      label: b.label,
      startDate: new Date(b.startDate),
      endDate: new Date(b.endDate),
    })),
    weatherMakeupDates: semester.weatherMakeupDates?.map((d) => new Date(d)),
    createdAt: new Date(semester.createdAt),
    updatedAt: new Date(semester.updatedAt),
  };
}

const sortByTerm = (semesters: MusicTogetherSemester[]): MusicTogetherSemester[] =>
  [...semesters].sort((a, b) => mtSemesterSortValue(a) - mtSemesterSortValue(b));

/** Music Together semesters in order, and the calls that change them. */
export function useMusicTogetherSemesters() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: MT_SEMESTERS_KEY,
    queryFn: async () =>
      (
        await callFunction<GetMusicTogetherSemestersRequest, GetMusicTogetherSemestersResponse>(
          'getMusicTogetherSemesters', {}
        )
      ).semesters.map(hydrateSemester),
    select: sortByTerm,
  });

  const writes = useMemo(() => {
    const list = cachedList<MusicTogetherSemester>(queryClient, MT_SEMESTERS_KEY);
    return {
      createSemester: async (
        input: CreateMusicTogetherSemesterInput
      ): Promise<MusicTogetherSemester> => {
        const result = await callFunction<
          CreateMusicTogetherSemesterRequest,
          CreateMusicTogetherSemesterResponse
        >('createMusicTogetherSemester', input);
        const semester = hydrateSemester(result.semester);
        list.add(semester);
        return semester;
      },
      updateSemester: async (
        input: UpdateMusicTogetherSemesterInput
      ): Promise<MusicTogetherSemester> => {
        const result = await callFunction<
          UpdateMusicTogetherSemesterRequest,
          UpdateMusicTogetherSemesterResponse
        >('updateMusicTogetherSemester', input);
        const semester = hydrateSemester(result.semester);
        list.replace(semester);
        return semester;
      },
    };
  }, [queryClient]);

  return { semestersState: useRequestState(query, 'Failed to fetch semesters'), ...writes };
}

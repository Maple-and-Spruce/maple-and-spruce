'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient, musicTogetherApi } from '@maple/ts/firebase/api-contract';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { MT_SEMESTERS_KEY } from './music-together-keys';
import { useRequestState } from './use-request-state';
import {
  mtSemesterSortValue,
  type MusicTogetherSemester,
  type CreateMusicTogetherSemesterInput,
  type UpdateMusicTogetherSemesterInput,
} from '@maple/ts/domain';

const api = createClient(musicTogetherApi, callRoute);

const sortByTerm = (semesters: MusicTogetherSemester[]): MusicTogetherSemester[] =>
  [...semesters].sort((a, b) => mtSemesterSortValue(a) - mtSemesterSortValue(b));

/** Music Together semesters in order, and the calls that change them. */
export function useMusicTogetherSemesters() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: MT_SEMESTERS_KEY,
    queryFn: async () => (await api.getMusicTogetherSemesters({})).semesters,
    select: sortByTerm,
  });

  const writes = useMemo(() => {
    const list = cachedList<MusicTogetherSemester>(queryClient, MT_SEMESTERS_KEY);
    return {
      createSemester: async (
        input: CreateMusicTogetherSemesterInput
      ): Promise<MusicTogetherSemester> => {
        const { semester } = await api.createMusicTogetherSemester(input);
        list.add(semester);
        return semester;
      },
      updateSemester: async (
        input: UpdateMusicTogetherSemesterInput
      ): Promise<MusicTogetherSemester> => {
        const { semester } = await api.updateMusicTogetherSemester(input);
        list.replace(semester);
        return semester;
      },
    };
  }, [queryClient]);

  return { semestersState: useRequestState(query, 'Failed to fetch semesters'), ...writes };
}

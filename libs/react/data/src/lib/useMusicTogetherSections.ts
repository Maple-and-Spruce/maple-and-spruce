'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient, musicTogetherApi } from '@maple/ts/firebase/api-contract';
import { cachedListIn } from './cached-list';
import { callRoute } from './call-route';
import type {
  MusicTogetherSection,
  CreateMusicTogetherSectionInput,
  UpdateMusicTogetherSectionInput,
} from '@maple/ts/domain';
import type { MusicTogetherSectionCounts } from '@maple/ts/firebase/api-types';
import { RequestStateUtil } from '@maple/ts/domain';
import { MT_SECTIONS_KEY } from './music-together-keys';
import { useRequestState } from './use-request-state';

const api = createClient(musicTogetherApi, callRoute);

export interface UseMusicTogetherSectionsFilters {
  /** Optionally scope to a single semester. */
  semesterId?: string;
}

function firstSessionMs(section: MusicTogetherSection): number {
  return section.sessions?.[0]
    ? new Date(section.sessions[0].dateTime).getTime()
    : 0;
}

const NO_COUNTS: Record<string, MusicTogetherSectionCounts> = {};

/** Music Together sections, soonest first, and the calls that change them. */
export function useMusicTogetherSections(
  filters?: UseMusicTogetherSectionsFilters
) {
  const semesterId = filters?.semesterId;
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...MT_SECTIONS_KEY, 'list', { semesterId }],
    queryFn: () => api.getMusicTogetherSections({ semesterId }),
    // Families register on the public page, which changes the counts.
    staleTime: 0,
  });
  const pageState = useRequestState(query, 'Failed to fetch sections');

  const writes = useMemo(() => {
    const list = cachedListIn<MusicTogetherSection, 'sections'>(
      queryClient,
      [...MT_SECTIONS_KEY, 'list', { semesterId }],
      'sections',
      MT_SECTIONS_KEY
    );
    return {
      createSection: async (
        input: CreateMusicTogetherSectionInput
      ): Promise<MusicTogetherSection> => {
        const { section } = await api.createMusicTogetherSection(input);
        list.add(section);
        return section;
      },
      updateSection: async (
        input: UpdateMusicTogetherSectionInput
      ): Promise<MusicTogetherSection> => {
        const { section } = await api.updateMusicTogetherSection(input);
        list.replace(section);
        return section;
      },
      duplicateSection: async (
        sourceSectionId: string
      ): Promise<MusicTogetherSection> => {
        const { section } = await api.duplicateMusicTogetherSection({ sourceSectionId });
        list.add(section);
        return section;
      },
    };
  }, [queryClient, semesterId]);

  return {
    sectionsState: useMemo(
      () =>
        RequestStateUtil.map(pageState, ({ sections }) =>
          [...sections].sort((a, b) => firstSessionMs(a) - firstSessionMs(b))
        ),
      [pageState]
    ),
    /** Registration counts (families + children), keyed by section id. */
    countsBySection: pageState.status === 'success' ? pageState.data.counts : NO_COUNTS,
    ...writes,
  };
}

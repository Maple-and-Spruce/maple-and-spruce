'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { cachedListIn } from './cached-list';
import { callFunction } from './call-route';
import { hydrateMusicTogetherSection as hydrateSection } from './hydrate-music-together';
import type {
  MusicTogetherSection,
  CreateMusicTogetherSectionInput,
  UpdateMusicTogetherSectionInput,
} from '@maple/ts/domain';
import type {
  GetMusicTogetherSectionsRequest,
  GetMusicTogetherSectionsResponse,
  MusicTogetherSectionCounts,
  CreateMusicTogetherSectionRequest,
  CreateMusicTogetherSectionResponse,
  UpdateMusicTogetherSectionRequest,
  UpdateMusicTogetherSectionResponse,
  DuplicateMusicTogetherSectionRequest,
  DuplicateMusicTogetherSectionResponse,
} from '@maple/ts/firebase/api-types';
import { RequestStateUtil } from '@maple/ts/domain';
import { MT_SECTIONS_KEY } from './music-together-keys';
import { useRequestState } from './use-request-state';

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
    queryFn: async () => {
      const { sections, counts } = await callFunction<
        GetMusicTogetherSectionsRequest,
        GetMusicTogetherSectionsResponse
      >('getMusicTogetherSections', { semesterId });
      return { sections: sections.map(hydrateSection), counts: counts ?? {} };
    },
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
        const result = await callFunction<
          CreateMusicTogetherSectionRequest,
          CreateMusicTogetherSectionResponse
        >('createMusicTogetherSection', input);
        const section = hydrateSection(result.section);
        list.add(section);
        return section;
      },
      updateSection: async (
        input: UpdateMusicTogetherSectionInput
      ): Promise<MusicTogetherSection> => {
        const result = await callFunction<
          UpdateMusicTogetherSectionRequest,
          UpdateMusicTogetherSectionResponse
        >('updateMusicTogetherSection', input);
        const section = hydrateSection(result.section);
        list.replace(section);
        return section;
      },
      duplicateSection: async (
        sourceSectionId: string
      ): Promise<MusicTogetherSection> => {
        const result = await callFunction<
          DuplicateMusicTogetherSectionRequest,
          DuplicateMusicTogetherSectionResponse
        >('duplicateMusicTogetherSection', { sourceSectionId });
        const section = hydrateSection(result.section);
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

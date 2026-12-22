'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { cachedListIn } from './cached-list';
import { callFunction } from './call-route';
import { MT_DEMOS_KEY } from './music-together-keys';
import { useRequestState } from './use-request-state';
import type {
  MusicTogetherDemo,
  CreateMusicTogetherDemoInput,
  UpdateMusicTogetherDemoInput,
} from '@maple/ts/domain';
import type {
  GetMusicTogetherDemosRequest,
  GetMusicTogetherDemosResponse,
  MusicTogetherDemoCounts,
  CreateMusicTogetherDemoRequest,
  CreateMusicTogetherDemoResponse,
  UpdateMusicTogetherDemoRequest,
  UpdateMusicTogetherDemoResponse,
  DeleteMusicTogetherDemoRequest,
  DeleteMusicTogetherDemoResponse,
} from '@maple/ts/firebase/api-types';
import { RequestStateUtil } from '@maple/ts/domain';

/** Hydrate ISO date strings (callable serialization) back into Dates. */
function hydrateDemo(demo: MusicTogetherDemo): MusicTogetherDemo {
  return {
    ...demo,
    dateTime: new Date(demo.dateTime),
    createdAt: new Date(demo.createdAt),
  };
}

function demoMs(demo: MusicTogetherDemo): number {
  return new Date(demo.dateTime).getTime();
}

const LIST_KEY = [...MT_DEMOS_KEY, 'list'];

const NO_COUNTS: Record<string, MusicTogetherDemoCounts> = {};

/** Music Together demo classes, soonest first, and the calls that change them. */
export function useMusicTogetherDemos() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: LIST_KEY,
    queryFn: async () => {
      const { demos, counts } = await callFunction<
        GetMusicTogetherDemosRequest,
        GetMusicTogetherDemosResponse
      >('getMusicTogetherDemos', {});
      return { demos: demos.map(hydrateDemo), counts: counts ?? {} };
    },
    // Families RSVP on the public page, which changes the counts.
    staleTime: 0,
  });
  const pageState = useRequestState(query, 'Failed to fetch demos');

  const writes = useMemo(() => {
    const list = cachedListIn<MusicTogetherDemo, 'demos'>(
      queryClient, LIST_KEY, 'demos', MT_DEMOS_KEY
    );
    return {
      createDemo: async (input: CreateMusicTogetherDemoInput): Promise<MusicTogetherDemo> => {
        const result = await callFunction<
          CreateMusicTogetherDemoRequest,
          CreateMusicTogetherDemoResponse
        >('createMusicTogetherDemo', input);
        const demo = hydrateDemo(result.demo);
        list.add(demo);
        return demo;
      },
      updateDemo: async (input: UpdateMusicTogetherDemoInput): Promise<MusicTogetherDemo> => {
        const result = await callFunction<
          UpdateMusicTogetherDemoRequest,
          UpdateMusicTogetherDemoResponse
        >('updateMusicTogetherDemo', input);
        const demo = hydrateDemo(result.demo);
        list.replace(demo);
        return demo;
      },
      deleteDemo: async (id: string): Promise<void> => {
        await callFunction<DeleteMusicTogetherDemoRequest, DeleteMusicTogetherDemoResponse>(
          'deleteMusicTogetherDemo', { id }
        );
        list.remove(id);
      },
    };
  }, [queryClient]);

  return {
    demosState: useMemo(
      () =>
        RequestStateUtil.map(pageState, ({ demos }) =>
          [...demos].sort((a, b) => demoMs(a) - demoMs(b))
        ),
      [pageState]
    ),
    /** RSVP counts, keyed by demo id. */
    countsByDemo: pageState.status === 'success' ? pageState.data.counts : NO_COUNTS,
    ...writes,
  };
}

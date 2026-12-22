'use client';

import { useQuery } from '@tanstack/react-query';
import { callFunction } from './call-route';
import { MT_SECTIONS_KEY } from './music-together-keys';
import { useRequestState } from './use-request-state';
import type { MusicTogetherInterest } from '@maple/ts/domain';
import type {
  GetMusicTogetherInterestRequest,
  GetMusicTogetherInterestResponse,
} from '@maple/ts/firebase/api-types';

/** Hydrate ISO date strings (callable serialization) back into Dates. */
function hydrateEntry(entry: MusicTogetherInterest): MusicTogetherInterest {
  return {
    ...entry,
    createdAt: new Date(entry.createdAt),
    updatedAt: new Date(entry.updatedAt),
  };
}

/**
 * Loads the cross-section Music Together interest list for the admin demand
 * view — the raw entries plus a per-section demand tally and section names.
 */
export function useMusicTogetherInterest() {
  const query = useQuery({
    queryKey: [...MT_SECTIONS_KEY, 'interest'],
    queryFn: async () => {
      const { entries, demand, sectionNames } = await callFunction<
        GetMusicTogetherInterestRequest,
        GetMusicTogetherInterestResponse
      >('getMusicTogetherInterest', {});
      return { entries: entries.map(hydrateEntry), demand, sectionNames };
    },
    // Families add themselves on the public page.
    staleTime: 0,
  });
  return { interestState: useRequestState(query, 'Failed to fetch interest list') };
}

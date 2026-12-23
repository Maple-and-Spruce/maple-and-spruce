'use client';

import { useQuery } from '@tanstack/react-query';
import { createClient, musicTogetherApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { MT_SECTIONS_KEY } from './music-together-keys';
import { useRequestState } from './use-request-state';

const api = createClient(musicTogetherApi, callRoute);

/**
 * Loads the cross-section Music Together interest list for the admin demand
 * view — the raw entries plus a per-section demand tally and section names.
 */
export function useMusicTogetherInterest() {
  const query = useQuery({
    queryKey: [...MT_SECTIONS_KEY, 'interest'],
    queryFn: () => api.getMusicTogetherInterest({}),
    // Families add themselves on the public page.
    staleTime: 0,
  });
  return { interestState: useRequestState(query, 'Failed to fetch interest list') };
}

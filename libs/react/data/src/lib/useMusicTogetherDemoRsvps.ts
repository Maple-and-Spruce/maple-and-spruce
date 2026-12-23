'use client';

import { useQuery } from '@tanstack/react-query';
import { createClient, musicTogetherApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { MT_DEMOS_KEY } from './music-together-keys';
import { useRequestState } from './use-request-state';

const api = createClient(musicTogetherApi, callRoute);

/**
 * Loads the free Music Together demo-class RSVPs (grouped per demo, split into
 * confirmed + waitlisted) for the admin viewer so the Owner / MT teacher can
 * see who's coming to each demo and follow up.
 */
export function useMusicTogetherDemoRsvps() {
  const query = useQuery({
    queryKey: [...MT_DEMOS_KEY, 'rsvps'],
    queryFn: () => api.getMusicTogetherDemoRsvps({}),
    // Families RSVP on the public page.
    staleTime: 0,
  });
  return { demoRsvpsState: useRequestState(query, 'Failed to fetch demo RSVPs') };
}

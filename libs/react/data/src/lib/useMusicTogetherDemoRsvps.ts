'use client';

import { useQuery } from '@tanstack/react-query';
import { callFunction } from './call-route';
import { MT_DEMOS_KEY } from './music-together-keys';
import { useRequestState } from './use-request-state';
import type {
  GetMusicTogetherDemoRsvpsRequest,
  GetMusicTogetherDemoRsvpsResponse,
  MusicTogetherDemoRsvpGroup,
} from '@maple/ts/firebase/api-types';

/** Hydrate ISO date strings (callable serialization) back into Dates. */
function hydrateGroup(
  group: MusicTogetherDemoRsvpGroup
): MusicTogetherDemoRsvpGroup {
  return {
    demo: {
      ...group.demo,
      dateTime: new Date(group.demo.dateTime),
      createdAt: new Date(group.demo.createdAt),
    },
    confirmed: group.confirmed.map((r) => ({
      ...r,
      createdAt: new Date(r.createdAt),
    })),
    waitlisted: group.waitlisted.map((r) => ({
      ...r,
      createdAt: new Date(r.createdAt),
    })),
  };
}

/**
 * Loads the free Music Together demo-class RSVPs (grouped per demo, split into
 * confirmed + waitlisted) for the admin viewer so the Owner / MT teacher can
 * see who's coming to each demo and follow up.
 */
export function useMusicTogetherDemoRsvps() {
  const query = useQuery({
    queryKey: [...MT_DEMOS_KEY, 'rsvps'],
    queryFn: async () => {
      const { demos } = await callFunction<
        GetMusicTogetherDemoRsvpsRequest,
        GetMusicTogetherDemoRsvpsResponse
      >('getMusicTogetherDemoRsvps', {});
      return { demos: demos.map(hydrateGroup) };
    },
    // Families RSVP on the public page.
    staleTime: 0,
  });
  return { demoRsvpsState: useRequestState(query, 'Failed to fetch demo RSVPs') };
}

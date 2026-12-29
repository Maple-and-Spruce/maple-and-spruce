'use client';

import { useQuery } from '@tanstack/react-query';
import { classWaitlistApi, createClient } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';
import { WAITLIST_KEY } from './waitlist-key';

const api = createClient(classWaitlistApi, callRoute);

/** How many people wait for each class, as `classId -> count` (admin). */
export function useClassWaitlistCounts(enabled = true) {
  const query = useQuery({
    queryKey: [...WAITLIST_KEY, 'counts'],
    queryFn: async () => (await api.getClassWaitlistCounts({})).counts,
    enabled,
  });
  return {
    waitlistCountsState: useRequestState(query, 'Failed to fetch class waitlist counts'),
  };
}

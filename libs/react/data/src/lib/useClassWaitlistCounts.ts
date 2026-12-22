'use client';

import { useQuery } from '@tanstack/react-query';
import type {
  GetClassWaitlistCountsRequest,
  GetClassWaitlistCountsResponse,
} from '@maple/ts/firebase/api-types';
import { callFunction } from './call-route';
import { useRequestState } from './use-request-state';
import { WAITLIST_KEY } from './waitlist-key';

/** How many people wait for each class, as `classId -> count` (admin). */
export function useClassWaitlistCounts() {
  const query = useQuery({
    queryKey: [...WAITLIST_KEY, 'counts'],
    queryFn: async () =>
      (
        await callFunction<GetClassWaitlistCountsRequest, GetClassWaitlistCountsResponse>(
          'getClassWaitlistCounts', {}
        )
      ).counts,
  });
  return {
    waitlistCountsState: useRequestState(query, 'Failed to fetch class waitlist counts'),
  };
}

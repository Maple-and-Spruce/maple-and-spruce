'use client';

import { useQuery } from '@tanstack/react-query';
import type {
  GetClassWaitlistRequest,
  GetClassWaitlistResponse,
} from '@maple/ts/firebase/api-types';
import { callFunction } from './call-route';
import { useRequestState } from './use-request-state';
import { WAITLIST_KEY } from './waitlist-key';

/**
 * A class's waitlist (admin). Read only: sign-ups come from the public page and
 * emails go out from the server.
 *
 * Pass `undefined`/empty `classId` to stay idle (e.g. before the route param
 * resolves) rather than firing a doomed request.
 */
export function useClassWaitlist(classId?: string) {
  const query = useQuery({
    queryKey: [...WAITLIST_KEY, 'class', classId],
    queryFn: async () =>
      (
        await callFunction<GetClassWaitlistRequest, GetClassWaitlistResponse>(
          'getClassWaitlist', { classId: classId ?? '' }
        )
      ).entries,
    enabled: !!classId,
  });
  return { waitlistState: useRequestState(query, 'Failed to fetch class waitlist') };
}

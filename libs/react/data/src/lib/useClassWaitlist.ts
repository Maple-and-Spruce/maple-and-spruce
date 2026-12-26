'use client';

import { useQuery } from '@tanstack/react-query';
import { classWaitlistApi, createClient } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';
import { WAITLIST_KEY } from './waitlist-key';

const api = createClient(classWaitlistApi, callRoute);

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
    queryFn: async () => (await api.getClassWaitlist({ classId: classId ?? '' })).entries,
    enabled: !!classId,
  });
  return { waitlistState: useRequestState(query, 'Failed to fetch class waitlist') };
}

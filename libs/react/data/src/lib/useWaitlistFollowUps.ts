'use client';

import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessageFor } from '@maple/ts/domain';
import type { RequestState } from '@maple/ts/domain';
import type {
  GetWaitlistFollowUpsRequest,
  GetWaitlistFollowUpsResponse,
  OptOutOfWaitlistEmailsRequest,
  OptOutOfWaitlistEmailsResponse,
  SendWaitlistFollowUpRequest,
  SendWaitlistFollowUpResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';
import { WAITLIST_KEY } from './waitlist-key';

/** Past waitlisters to tell about open classes, by category (admin). */
export function useWaitlistFollowUps() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...WAITLIST_KEY, 'followUps'],
    queryFn: async () =>
      (
        await callRoute<GetWaitlistFollowUpsRequest, GetWaitlistFollowUpsResponse>(
          'classWaitlist', 'getWaitlistFollowUps', {}
        )
      ).followUps,
    // Who has already been emailed decides who gets emailed next.
    staleTime: 0,
  });

  /** Email these people, then reload the list behind the page. */
  const sendFollowUp = useCallback(
    async (categoryId: string, emails: string[]): Promise<SendWaitlistFollowUpResponse> => {
      const result = await callRoute<SendWaitlistFollowUpRequest, SendWaitlistFollowUpResponse>(
        'classWaitlist', 'sendWaitlistFollowUp', { categoryId, emails }
      );
      await queryClient.invalidateQueries({ queryKey: WAITLIST_KEY });
      return result;
    },
    [queryClient]
  );

  return {
    followUpsState: useRequestState(query, 'Failed to load the waitlist follow-ups'),
    sendFollowUp,
  };
}

/**
 * The public "Stop these emails" page: opt out the address a link is for. That
 * page has no sign-in and so no query cache; keep this free of query hooks.
 */
export function useEmailOptOut() {
  const [optOutState, setOptOutState] = useState<RequestState<true>>({
    status: 'idle',
  });

  const optOut = useCallback(async (token: string) => {
    setOptOutState({ status: 'loading' });
    try {
      await callRoute<OptOutOfWaitlistEmailsRequest, OptOutOfWaitlistEmailsResponse>(
        'classWaitlist', 'optOutOfWaitlistEmails', { token }
      );
      setOptOutState({ status: 'success', data: true });
    } catch (error) {
      setOptOutState({
        status: 'error',
        error: errorMessageFor(error, 'That did not work. Please try again.'),
      });
    }
  }, []);

  return { optOutState, optOut };
}

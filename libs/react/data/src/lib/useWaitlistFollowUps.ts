'use client';

import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { errorMessageFor } from '@maple/ts/domain';
import type { RequestState } from '@maple/ts/domain';
import type { SendWaitlistFollowUpResponse } from '@maple/ts/firebase/api-types';
import { createClient, classWaitlistApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';
import { WAITLIST_KEY } from './waitlist-key';

const api = createClient(classWaitlistApi, callRoute);

/**
 * Past waitlisters to tell about open classes, by category (admin). Pass
 * `enabled` false to hold the fetch, which also checks opt-outs in MailerLite.
 */
export function useWaitlistFollowUps(enabled = true) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...WAITLIST_KEY, 'followUps'],
    queryFn: async () => (await api.getWaitlistFollowUps({})).followUps,
    // Who has already been emailed decides who gets emailed next.
    staleTime: 0,
    enabled,
  });

  /** Email these people, then reload the list behind the page. */
  const sendFollowUp = useCallback(
    async (categoryId: string, emails: string[]): Promise<SendWaitlistFollowUpResponse> => {
      const result = await api.sendWaitlistFollowUp({ categoryId, emails });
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
      await api.optOutOfWaitlistEmails({ token });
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

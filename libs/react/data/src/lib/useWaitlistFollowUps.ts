'use client';

import { useCallback, useEffect, useState } from 'react';
import { httpsCallableFromURL } from 'firebase/functions';
import {
  getMapleFunctions,
  routerCallableUrl,
} from '@maple/ts/firebase/firebase-config';
import { errorMessageFor } from '@maple/ts/domain';
import type { RequestState, WaitlistFollowUp } from '@maple/ts/domain';
import type {
  GetWaitlistFollowUpsRequest,
  GetWaitlistFollowUpsResponse,
  OptOutOfWaitlistEmailsRequest,
  OptOutOfWaitlistEmailsResponse,
  SendWaitlistFollowUpRequest,
  SendWaitlistFollowUpResponse,
} from '@maple/ts/firebase/api-types';

/** Past waitlisters to tell about open classes, by category (admin). */
export function useWaitlistFollowUps() {
  const [followUpsState, setFollowUpsState] = useState<
    RequestState<WaitlistFollowUp[]>
  >({ status: 'idle' });

  const load = useCallback(async () => {
    try {
      const fn = httpsCallableFromURL<
        GetWaitlistFollowUpsRequest,
        GetWaitlistFollowUpsResponse
      >(
        getMapleFunctions(),
        routerCallableUrl('classWaitlist', 'getWaitlistFollowUps')
      );
      const result = await fn({});
      setFollowUpsState({ status: 'success', data: result.data.followUps });
    } catch (error) {
      console.error('Failed to load waitlist follow-ups:', error);
      setFollowUpsState({
        status: 'error',
        error: errorMessageFor(error, 'Failed to load the waitlist follow-ups'),
      });
    }
  }, []);

  useEffect(() => {
    setFollowUpsState({ status: 'loading' });
    void load();
  }, [load]);

  /** Email these people, then reload the list behind the page. */
  const sendFollowUp = useCallback(
    async (
      categoryId: string,
      emails: string[]
    ): Promise<SendWaitlistFollowUpResponse> => {
      const fn = httpsCallableFromURL<
        SendWaitlistFollowUpRequest,
        SendWaitlistFollowUpResponse
      >(
        getMapleFunctions(),
        routerCallableUrl('classWaitlist', 'sendWaitlistFollowUp')
      );
      const result = await fn({ categoryId, emails });
      await load();
      return result.data;
    },
    [load]
  );

  return { followUpsState, sendFollowUp };
}

/** The public "Stop these emails" page: opt out the address a link is for. */
export function useEmailOptOut() {
  const [optOutState, setOptOutState] = useState<RequestState<true>>({
    status: 'idle',
  });

  const optOut = useCallback(async (token: string) => {
    setOptOutState({ status: 'loading' });
    try {
      const fn = httpsCallableFromURL<
        OptOutOfWaitlistEmailsRequest,
        OptOutOfWaitlistEmailsResponse
      >(
        getMapleFunctions(),
        routerCallableUrl('classWaitlist', 'optOutOfWaitlistEmails')
      );
      await fn({ token });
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

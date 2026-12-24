'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { RegistrationActivity, RequestState } from '@maple/ts/domain';
import { createClient, registrationsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useConfirmedRequestState } from './use-request-state';

const api = createClient(registrationsApi, callRoute);

const HISTORY_KEY = ['registrationHistory'];

/**
 * A registration's history. Fetched when a registration is picked; call
 * `refetchHistory` after something that adds to it. `null` fetches nothing.
 *
 * Confirmed, never remembered: it is the record of what was refunded.
 */
export function useRegistrationHistory(registrationId: string | null): {
  historyState: RequestState<RegistrationActivity[]>;
  refetchHistory: () => Promise<void>;
} {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...HISTORY_KEY, registrationId],
    queryFn: async () =>
      // Absent only while an older server is still deployed.
      (
        await api.getRegistration({ id: registrationId as string })
      ).activity ?? [],
    enabled: registrationId !== null,
    staleTime: 0,
  });

  return {
    historyState: useConfirmedRequestState(query, 'Failed to load the history'),
    refetchHistory: useCallback(
      () => queryClient.invalidateQueries({ queryKey: [...HISTORY_KEY, registrationId] }),
      [queryClient, registrationId]
    ),
  };
}

'use client';

import { useQuery } from '@tanstack/react-query';
import { createClient, payoutsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useConfirmedRequestState } from './use-request-state';

const api = createClient(payoutsApi, callRoute);

export interface UseTeacherPayoutsOptions {
  /** Inclusive start of the period. */
  from: Date;
  /** Inclusive end of the period. */
  to: Date;
  /** Optional — limit results to a single teacher. */
  teacherId?: string;
}

/**
 * Hook for the teacher payouts report. Re-fetches whenever the inputs change.
 *
 * Confirmed, never remembered: this is the source of truth for what is owed.
 */
export function useTeacherPayouts({ from, to, teacherId }: UseTeacherPayoutsOptions) {
  const period = { from: from.toISOString(), to: to.toISOString() };
  const query = useQuery({
    queryKey: ['teacherPayouts', { ...period, teacherId }],
    queryFn: async () => (await api.getTeacherPayouts({ ...period, teacherId })).payouts,
    staleTime: 0,
  });
  return { payoutsState: useConfirmedRequestState(query, 'Failed to fetch payouts') };
}

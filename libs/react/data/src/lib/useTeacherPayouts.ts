'use client';

import { useQuery } from '@tanstack/react-query';
import type { TeacherPayout } from '@maple/ts/domain';
import type {
  GetTeacherPayoutsRequest,
  GetTeacherPayoutsResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useConfirmedRequestState } from './use-request-state';

export interface UseTeacherPayoutsOptions {
  /** Inclusive start of the period. */
  from: Date;
  /** Inclusive end of the period. */
  to: Date;
  /** Optional — limit results to a single teacher. */
  teacherId?: string;
}

/**
 * Rehydrate date fields on each payout line — they arrive as ISO
 * strings over the wire.
 */
function hydratePayout(payout: TeacherPayout): TeacherPayout {
  return {
    ...payout,
    lines: payout.lines.map((line) => ({
      ...line,
      scheduledAt: new Date(line.scheduledAt),
    })),
  };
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
    queryFn: async () =>
      (
        await callRoute<GetTeacherPayoutsRequest, GetTeacherPayoutsResponse>(
          'payouts', 'getTeacherPayouts', { ...period, teacherId }
        )
      ).payouts.map(hydratePayout),
    staleTime: 0,
  });
  return { payoutsState: useConfirmedRequestState(query, 'Failed to fetch payouts') };
}

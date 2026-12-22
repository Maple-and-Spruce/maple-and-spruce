'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ManualInvoicePaymentSource } from '@maple/ts/domain';
import type {
  GetMyDayLessonsRequest,
  GetMyDayLessonsResponse,
  RecordInvoicePaymentRequest,
  RecordInvoicePaymentResponse,
} from '@maple/ts/firebase/api-types';
import { callFunction, callRoute } from './call-route';
import { LESSONS_KEY } from './lesson-keys';
import { today } from './today';
import { useConfirmedRequestState } from './use-request-state';

/**
 * Hook for the teacher "My Day" page (legacy #631): the signed-in teacher's
 * lessons for today, and recording a Venmo or other payment taken in person on
 * a lesson's invoice. Both are ownership-checked server-side.
 *
 * The day is confirmed, never remembered, because it says which invoices are
 * paid: a teacher shown an old "due" could ask a family to pay twice.
 */
export function useMyDay() {
  const queryClient = useQueryClient();
  const { key, from, to } = today();
  const query = useQuery({
    queryKey: [...LESSONS_KEY, 'myDay', key],
    queryFn: () =>
      callRoute<GetMyDayLessonsRequest, GetMyDayLessonsResponse>(
        'lessons', 'getMyDayLessons', { from, to }
      ),
    staleTime: 0,
  });

  /** Resolves once the day has reloaded, so "Paid" is what the server says. */
  const recordPayment = useCallback(
    async (invoiceId: string, source: ManualInvoicePaymentSource): Promise<void> => {
      await callFunction<RecordInvoicePaymentRequest, RecordInvoicePaymentResponse>(
        'recordInvoicePayment', { id: invoiceId, source }
      );
      await queryClient.invalidateQueries({ queryKey: LESSONS_KEY });
    },
    [queryClient]
  );

  return { dayState: useConfirmedRequestState(query, 'Failed to fetch'), recordPayment };
}

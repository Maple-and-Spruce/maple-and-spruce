'use client';

import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { ClassInstructorStatement, PayoutEmailOutcome } from '@maple/ts/domain';
import type {
  MarkClassInstructorStatementPaidRequest,
  RecordClassInstructorPaymentRequest,
  RecordClassInstructorPaymentResponse,
} from '@maple/ts/firebase/api-types';
import { createClient, payoutsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { INBOX_KEY } from './lesson-keys';
import { useLiveRequestState } from './use-request-state';

const api = createClient(payoutsApi, callRoute);

/** Prefix of the preview, the list and each statement: one write moves them all. */
const STATEMENTS_KEY = ['classInstructorPayouts'];

/** Records a payment made in Square. Moves no money. */
const recordStatementPaid = (input: MarkClassInstructorStatementPaidRequest) =>
  api.markClassInstructorStatementPaid(input);

/** The Home Inbox lists who is waiting to be paid, so it moves with these. */
const refreshPayouts = async (queryClient: QueryClient): Promise<void> => {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: STATEMENTS_KEY }),
    queryClient.invalidateQueries({ queryKey: INBOX_KEY }),
  ]);
};

/**
 * Class-instructor payouts: where each instructor stands (finished sessions
 * not on a statement yet, statements waiting to be marked paid, paid this
 * year), plus every statement. Generate, mark paid and void refresh both, and
 * resolve once they have.
 *
 * Read live: while they refresh, no Generate or Mark paid is offered from the
 * old numbers.
 *
 * `throughDate` (`YYYY-MM-DD`) leaves later sessions for another statement;
 * omit it for everything that has finished.
 */
export function useClassInstructorPayouts({ throughDate }: { throughDate?: string } = {}) {
  const queryClient = useQueryClient();
  const preview = useQuery({
    queryKey: [...STATEMENTS_KEY, 'preview', { throughDate }],
    queryFn: () => api.previewClassInstructorPayouts(throughDate ? { throughDate } : {}),
    staleTime: 0,
  });
  const statements = useQuery({
    queryKey: [...STATEMENTS_KEY, 'list'],
    queryFn: () => api.getClassInstructorStatements({}),
    staleTime: 0,
  });

  const writes = useMemo(() => {
    const refresh = () => refreshPayouts(queryClient);
    return {
      generateStatement: async (instructorId: string): Promise<ClassInstructorStatement> => {
        const { statement } = await api.generateClassInstructorStatement({
          instructorId,
          ...(throughDate && { throughDate }),
        });
        await refresh();
        return statement;
      },
      markStatementPaid: async (
        input: MarkClassInstructorStatementPaidRequest
      ): Promise<PayoutEmailOutcome> => {
        const { email } = await recordStatementPaid(input);
        await refresh();
        return email;
      },
      /**
       * "I paid this": one statement, generated and marked paid together.
       * Refreshes whatever happens: a refusal means the page was out of date,
       * and a lost reply may still have been recorded.
       */
      recordPayment: async (
        input: RecordClassInstructorPaymentRequest
      ): Promise<RecordClassInstructorPaymentResponse> => {
        try {
          return await api.recordClassInstructorPayment(input);
        } finally {
          void refresh();
        }
      },
      voidStatement: async (id: string): Promise<void> => {
        await api.voidClassInstructorStatement({ id });
        await refresh();
      },
    };
  }, [queryClient, throughDate]);

  return {
    previewState: useLiveRequestState(preview, 'Failed to load payouts'),
    statementsState: useLiveRequestState(statements, 'Failed to load statements'),
    ...writes,
  };
}

/** One statement, with the reasons a pending one no longer matches the data. */
export function useClassInstructorStatement(id: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...STATEMENTS_KEY, 'statement', id],
    queryFn: () => api.getClassInstructorStatement({ id }),
    staleTime: 0,
  });

  const markStatementPaid = useCallback(
    async (input: MarkClassInstructorStatementPaidRequest): Promise<PayoutEmailOutcome> => {
      const { email } = await recordStatementPaid(input);
      await refreshPayouts(queryClient);
      return email;
    },
    [queryClient]
  );

  return {
    statementState: useLiveRequestState(query, 'Failed to load statement'),
    markStatementPaid,
  };
}

'use client';

import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ClassInstructorStatement,
  StatementAdjustment,
  StatementClassLine,
} from '@maple/ts/domain';
import type {
  ClassInstructorPayoutPreview,
  GenerateClassInstructorStatementRequest,
  GenerateClassInstructorStatementResponse,
  GetClassInstructorStatementRequest,
  GetClassInstructorStatementResponse,
  GetClassInstructorStatementsRequest,
  GetClassInstructorStatementsResponse,
  MarkClassInstructorStatementPaidRequest,
  MarkClassInstructorStatementPaidResponse,
  PreviewClassInstructorPayoutsRequest,
  PreviewClassInstructorPayoutsResponse,
  VoidClassInstructorStatementRequest,
  VoidClassInstructorStatementResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useLiveRequestState } from './use-request-state';

// Dates cross the wire as ISO strings; these put them back.

function hydrateClassLine(line: StatementClassLine): StatementClassLine {
  return { ...line, sessions: line.sessions.map((s) => ({ ...s, at: new Date(s.at) })) };
}

function hydrateAdjustment(adjustment: StatementAdjustment): StatementAdjustment {
  return {
    ...adjustment,
    refundedAt: adjustment.refundedAt ? new Date(adjustment.refundedAt) : undefined,
  };
}

export function hydrateStatement(statement: ClassInstructorStatement): ClassInstructorStatement {
  return {
    ...statement,
    classes: statement.classes.map(hydrateClassLine),
    adjustments: statement.adjustments.map(hydrateAdjustment),
    voidedAt: statement.voidedAt ? new Date(statement.voidedAt) : undefined,
    createdAt: new Date(statement.createdAt),
    updatedAt: new Date(statement.updatedAt),
  };
}

function hydratePreview(preview: ClassInstructorPayoutPreview): ClassInstructorPayoutPreview {
  return {
    ...preview,
    classes: preview.classes.map(hydrateClassLine),
    adjustments: preview.adjustments.map(hydrateAdjustment),
  };
}

const route = <Req, Res>(name: string, request: Req): Promise<Res> =>
  callRoute<Req, Res>('payouts', name, request);

/** Prefix of the preview, the list and each statement: one write moves them all. */
const STATEMENTS_KEY = ['classInstructorPayouts'];

/** Records a payment made in Square. Moves no money. */
const recordStatementPaid = (input: MarkClassInstructorStatementPaidRequest) =>
  route<MarkClassInstructorStatementPaidRequest, MarkClassInstructorStatementPaidResponse>(
    'markClassInstructorStatementPaid', input
  );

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
    queryFn: async () => {
      const response = await route<
        PreviewClassInstructorPayoutsRequest,
        PreviewClassInstructorPayoutsResponse
      >('previewClassInstructorPayouts', throughDate ? { throughDate } : {});
      return { ...response, previews: response.previews.map(hydratePreview) };
    },
    staleTime: 0,
  });
  const statements = useQuery({
    queryKey: [...STATEMENTS_KEY, 'list'],
    queryFn: async () => {
      const response = await route<
        GetClassInstructorStatementsRequest,
        GetClassInstructorStatementsResponse
      >('getClassInstructorStatements', {});
      return { ...response, statements: response.statements.map(hydrateStatement) };
    },
    staleTime: 0,
  });

  const writes = useMemo(() => {
    const refresh = () => queryClient.invalidateQueries({ queryKey: STATEMENTS_KEY });
    return {
      generateStatement: async (instructorId: string): Promise<ClassInstructorStatement> => {
        const { statement } = await route<
          GenerateClassInstructorStatementRequest,
          GenerateClassInstructorStatementResponse
        >('generateClassInstructorStatement', {
          instructorId,
          ...(throughDate && { throughDate }),
        });
        await refresh();
        return hydrateStatement(statement);
      },
      markStatementPaid: async (
        input: MarkClassInstructorStatementPaidRequest
      ): Promise<void> => {
        await recordStatementPaid(input);
        await refresh();
      },
      voidStatement: async (id: string): Promise<void> => {
        await route<VoidClassInstructorStatementRequest, VoidClassInstructorStatementResponse>(
          'voidClassInstructorStatement', { id }
        );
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
    queryFn: async () => {
      const response = await route<
        GetClassInstructorStatementRequest,
        GetClassInstructorStatementResponse
      >('getClassInstructorStatement', { id });
      return { ...response, statement: hydrateStatement(response.statement) };
    },
    staleTime: 0,
  });

  const markStatementPaid = useCallback(
    async (input: MarkClassInstructorStatementPaidRequest): Promise<void> => {
      await recordStatementPaid(input);
      await queryClient.invalidateQueries({ queryKey: STATEMENTS_KEY });
    },
    [queryClient]
  );

  return {
    statementState: useLiveRequestState(query, 'Failed to load statement'),
    markStatementPaid,
  };
}

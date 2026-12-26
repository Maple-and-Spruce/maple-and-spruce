// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  routes: {} as Record<string, ReturnType<typeof vi.fn>>,
}));

vi.mock('firebase/functions', () => ({
  httpsCallableFromURL: (_functions: unknown, url: string) => mocks.routes[url],
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (router: string, name: string) => `${router}/${name}`,
}));

import { payoutsApi } from '@maple/ts/firebase/api-contract';
import { INBOX_KEY } from './lesson-keys';
import { queryWrapper } from './testing/query-wrapper';
import {
  useClassInstructorPayouts,
  useClassInstructorStatement,
} from './useClassInstructorPayouts';

/** What the server sends: dates as text, with a list of where they are. */
const sent = (data: unknown) => ({ data: payoutsApi.wire.encode(data) });

const statement = {
  id: 'stmt-1',
  instructorId: 'inst-1',
  instructorName: 'Test Instructor',
  payRate: 0.8,
  month: '2026-10',
  status: 'pending',
  classes: [
    {
      classId: 'class-1',
      className: 'Stained Glass Basics',
      totalSessions: 1,
      sessions: [{ index: 0, at: new Date('2026-10-07T22:00:00.000Z') }],
      includesEarlierMonths: false,
      headcount: 1,
      registrationIds: ['reg-1'],
      grossCents: 5000,
      shareCents: 4000,
    },
  ],
  adjustments: [
    { kind: 'refund', registrationId: 'reg-0', classId: 'c0', className: 'Weaving', refundedAt: new Date('2026-10-20T12:00:00.000Z'), shareCents: -1000 },
    { kind: 'refund', registrationId: 'reg-9', classId: 'c0', className: 'Weaving', shareCents: -500 },
  ],
  grossCents: 5000,
  shareCents: 4000,
  adjustmentsCents: -1500,
  totalOwedCents: 2500,
  entryIds: [],
  createdAt: new Date('2026-11-02T12:00:00.000Z'),
  updatedAt: new Date('2026-11-02T12:00:00.000Z'),
  voidedAt: new Date('2026-11-03T12:00:00.000Z'),
};

const unpaid = { ...statement, missingRateConfig: false };

describe('useClassInstructorPayouts', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.routes = {
      'payouts/previewClassInstructorPayouts': vi
        .fn()
        .mockResolvedValue(sent({ previews: [unpaid] })),
      'payouts/getClassInstructorStatements': vi.fn().mockResolvedValue(
        sent({ statements: [statement], paidThisYearByInstructor: { 'inst-1': 9000 } })
      ),
      'payouts/generateClassInstructorStatement': vi
        .fn()
        .mockResolvedValue(sent({ statement })),
      'payouts/markClassInstructorStatementPaid': vi
        .fn()
        .mockResolvedValue(sent({ statement, email: 'queued' })),
      'payouts/voidClassInstructorStatement': vi.fn().mockResolvedValue({ data: {} }),
      'payouts/getClassInstructorStatement': vi
        .fn()
        .mockResolvedValue(sent({ statement, staleReasons: [] })),
    };
  });

  it('loads the preview and the statements, with dates as dates', async () => {
    const { result } = renderHook(() => useClassInstructorPayouts(), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(result.current.previewState.status).toBe('success'));
    await waitFor(() => expect(result.current.statementsState.status).toBe('success'));

    // No cutoff: everything that has finished.
    expect(mocks.routes['payouts/previewClassInstructorPayouts']).toHaveBeenCalledWith({});
    const preview = result.current.previewState;
    if (preview.status !== 'success') throw new Error('unreachable');
    expect(preview.data.previews[0].classes[0].sessions[0].at).toBeInstanceOf(Date);
    expect(preview.data.previews[0].adjustments[0].refundedAt).toBeInstanceOf(Date);
    expect(preview.data.previews[0].adjustments[1].refundedAt).toBeUndefined();

    const statements = result.current.statementsState;
    if (statements.status !== 'success') throw new Error('unreachable');
    expect(statements.data.statements[0].createdAt).toBeInstanceOf(Date);
    expect(statements.data.statements[0].voidedAt).toBeInstanceOf(Date);
    expect(statements.data.paidThisYearByInstructor).toEqual({ 'inst-1': 9000 });
  });

  it('reports failures as error state', async () => {
    mocks.routes['payouts/previewClassInstructorPayouts'].mockRejectedValue(new Error('boom'));
    mocks.routes['payouts/getClassInstructorStatements'].mockRejectedValue('nope');
    const { result } = renderHook(() => useClassInstructorPayouts(), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(result.current.previewState).toEqual({ status: 'error', error: 'boom' }));
    await waitFor(() =>
      expect(result.current.statementsState).toEqual({ status: 'error', error: 'Failed to load statements' })
    );
  });

  it('generates, marks paid and voids, refreshing both lists each time', async () => {
    const { result } = renderHook(() => useClassInstructorPayouts(), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(result.current.statementsState.status).toBe('success'));
    const preview = mocks.routes['payouts/previewClassInstructorPayouts'];
    const list = mocks.routes['payouts/getClassInstructorStatements'];

    let generated;
    await act(async () => {
      generated = await result.current.generateStatement('inst-1');
    });
    expect(mocks.routes['payouts/generateClassInstructorStatement']).toHaveBeenCalledWith({
      instructorId: 'inst-1',
    });
    expect(generated).toMatchObject({ id: 'stmt-1', createdAt: expect.any(Date) });

    await act(async () => {
      const email = await result.current.markStatementPaid({ id: 'stmt-1', paidOn: '2026-11-05', paymentMethod: 'payroll' });
      expect(email).toBe('queued');
      await result.current.voidStatement('stmt-2');
    });
    expect(mocks.routes['payouts/voidClassInstructorStatement']).toHaveBeenCalledWith({ id: 'stmt-2' });
    expect(preview).toHaveBeenCalledTimes(4);
    expect(list).toHaveBeenCalledTimes(4);
  });
});

describe('recordPayment', () => {
  const input = {
    requestId: '0f3b1c52-7a51-4c1e-9d7a-2f6f0c1b9e11',
    instructorId: 'inst-1',
    expectedTotalCents: 2500,
    paidOn: '2026-11-05',
    paymentMethod: 'payroll' as const,
  };

  it.each([
    ['recorded', () => Promise.resolve(sent({ outcome: 'recorded', statement, email: 'queued' }))],
    ['refused', () => Promise.resolve(sent({ outcome: 'amount-changed', totalOwedCents: 100 }))],
    ['lost', () => Promise.reject(new Error('Network unavailable'))],
  ])('refreshes the page and the Home inbox when the payment is %s', async (kind, reply) => {
    mocks.routes['payouts/recordClassInstructorPayment'] = vi.fn(reply);
    const { wrapper, client } = queryWrapper();
    client.setQueryData(INBOX_KEY, []);
    const { result } = renderHook(() => useClassInstructorPayouts(), { wrapper });
    await waitFor(() => expect(result.current.statementsState.status).toBe('success'));
    const preview = mocks.routes['payouts/previewClassInstructorPayouts'];
    const before = preview.mock.calls.length;

    await act(async () => {
      const sending = result.current.recordPayment(input);
      if (kind === 'lost') await expect(sending).rejects.toThrow('Network unavailable');
      else await sending;
    });
    expect(mocks.routes['payouts/recordClassInstructorPayment']).toHaveBeenCalledWith(input);
    await waitFor(() => expect(preview.mock.calls.length).toBe(before + 1));
    expect(client.getQueryState(INBOX_KEY)?.isInvalidated).toBe(true);
  });
});

describe('useClassInstructorPayouts with a through date', () => {
  it('previews and generates only up to that day, and refetches when it changes', async () => {
    const { result, rerender } = renderHook(
      ({ throughDate }: { throughDate?: string }) => useClassInstructorPayouts({ throughDate }),
      { wrapper: queryWrapper().wrapper, initialProps: { throughDate: '2026-11-08' } as { throughDate?: string } }
    );
    await waitFor(() => expect(result.current.previewState.status).toBe('success'));
    const preview = mocks.routes['payouts/previewClassInstructorPayouts'];
    expect(preview).toHaveBeenLastCalledWith({ throughDate: '2026-11-08' });

    await act(async () => {
      await result.current.generateStatement('inst-1');
    });
    expect(mocks.routes['payouts/generateClassInstructorStatement']).toHaveBeenCalledWith({
      instructorId: 'inst-1',
      throughDate: '2026-11-08',
    });

    rerender({ throughDate: undefined });
    await waitFor(() => expect(preview).toHaveBeenLastCalledWith({}));
  });
});

describe('useClassInstructorStatement', () => {
  it('loads one statement and refreshes it after marking it paid', async () => {
    const { result } = renderHook(() => useClassInstructorStatement('stmt-1'), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(result.current.statementState.status).toBe('success'));
    const state = result.current.statementState;
    if (state.status !== 'success') throw new Error('unreachable');
    expect(state.data.statement.classes[0].sessions[0].at).toBeInstanceOf(Date);

    await act(async () => {
      await result.current.markStatementPaid({ id: 'stmt-1', paidOn: '2026-11-05', paymentMethod: 'bill-pay' });
    });
    expect(mocks.routes['payouts/getClassInstructorStatement']).toHaveBeenCalledTimes(2);
  });

  it('reports a failure', async () => {
    mocks.routes['payouts/getClassInstructorStatement'].mockRejectedValue(new Error('not found'));
    const { result } = renderHook(() => useClassInstructorStatement('missing'), { wrapper: queryWrapper().wrapper });
    await waitFor(() =>
      expect(result.current.statementState).toEqual({ status: 'error', error: 'not found' })
    );
  });
});

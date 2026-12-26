// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  calls: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(),
  httpsCallableFromURL: (_functions: unknown, route: string) => mocks.calls[route],
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (router: string, route: string) => `${router}/${route}`,
}));

import { queryWrapper } from './testing/query-wrapper';
import { useRegistrationMoveTargets, useRegistrations } from './useRegistrations';

type Row = { id: string; status: string; refundedAmountCents?: number };
let stored: Row[];
const list = () =>
  vi.fn(async ({ status }: { status?: string }) => ({
    data: { registrations: stored.filter((r) => !status || r.status === status) },
  }));
const rows = (state: { status: string; data?: unknown }) =>
  state.status === 'success'
    ? (state.data as Row[]).map((r) => `${r.id}:${r.status}`)
    : state.status;

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  stored = [{ id: 'a', status: 'confirmed' }, { id: 'b', status: 'confirmed' }];
  mocks.calls = { 'registrations/getRegistrations': list() };
});
afterEach(() => vi.restoreAllMocks());

const open = async (status?: string) => {
  const { wrapper } = queryWrapper();
  const view = renderHook(
    () => useRegistrations({ status: status as never }, { confirmed: true }),
    { wrapper }
  );
  await waitFor(() => expect(rows(view.result.current.registrationsState)).toHaveLength(2));
  return { ...view, wrapper };
};

describe('refunding a registration', () => {
  it('keeps it on screen as the server left it, even when it no longer fits the filter', async () => {
    const { result } = await open('confirmed');
    let finish!: () => void;
    mocks.calls['registrationPayments/cancelRegistration'] = vi.fn(async ({ id }) => {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      stored = stored.map((r) => (r.id === id ? { ...r, status: 'refunded' } : r));
      return { data: { registration: { id, status: 'refunded' }, refundId: 'ref-1' } };
    });

    let refunding!: Promise<{ refundId?: string }>;
    act(() => {
      refunding = result.current.cancelRegistration('a', true);
    });
    // Not shown as refunded while the server is still deciding.
    expect(rows(result.current.registrationsState)).toEqual(['a:confirmed', 'b:confirmed']);
    await act(async () => {
      finish();
      expect((await refunding).refundId).toBe('ref-1');
    });
    await waitFor(() =>
      expect(rows(result.current.registrationsState)).toEqual(['a:refunded', 'b:confirmed'])
    );
    expect(mocks.calls['registrations/getRegistrations']).toHaveBeenCalledTimes(1);
    expect(mocks.calls['registrationPayments/cancelRegistration']).toHaveBeenCalledTimes(1);
  });

  it('sends exactly the refund that was chosen', async () => {
    const { result } = await open();
    const cancel = vi.fn(async (_request: unknown) => ({ data: { registration: stored[0] } }));
    mocks.calls['registrationPayments/cancelRegistration'] = cancel;
    await act(() => result.current.cancelRegistration('a', true));
    await act(() => result.current.cancelRegistration('a', true, false, 1250));
    await act(() => result.current.cancelRegistration('a', false, true));
    await act(() => result.current.cancelRegistration('a', false, false, 1250));
    expect(cancel.mock.calls.map(([request]) => request)).toEqual([
      { id: 'a', refund: true },
      { id: 'a', refund: true, refundCents: 1250 },
      { id: 'a', refund: false, refundedInSquare: true },
      { id: 'a', refund: false },
    ]);
  });

  it('a failed refund reaches the caller, is not retried, and changes nothing', async () => {
    const { result } = await open();
    // The kind of error a read would retry once.
    mocks.calls['registrationPayments/cancelRegistration'] = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('unavailable'), { code: 'functions/unavailable' }));
    await act(async () => {
      await expect(result.current.cancelRegistration('a', true)).rejects.toThrow('unavailable');
    });
    expect(mocks.calls['registrationPayments/cancelRegistration']).toHaveBeenCalledTimes(1);
    expect(rows(result.current.registrationsState)).toEqual(['a:confirmed', 'b:confirmed']);
  });
});

describe('useRegistrations', () => {
  it('saves a staff note onto the registration on screen', async () => {
    const { result } = await open();
    mocks.calls['registrations/updateRegistration'] = vi.fn(async () => ({
      data: { registration: { id: 'b', status: 'no-show' } },
    }));
    await act(() => result.current.updateRegistration({ id: 'b' } as never));
    await waitFor(() =>
      expect(rows(result.current.registrationsState)).toEqual(['a:confirmed', 'b:no-show'])
    );
  });

  it('a page that refunds waits for the server; one that only counts does not', async () => {
    const { wrapper, unmount } = await open();
    unmount();
    mocks.calls['registrations/getRegistrations'] = vi.fn(() => new Promise(() => undefined));
    const { result } = renderHook(
      () => ({
        refunds: useRegistrations({}, { confirmed: true }),
        counts: useRegistrations(),
      }),
      { wrapper }
    );
    expect(result.current.refunds.registrationsState.status).toBe('loading');
    expect(rows(result.current.counts.registrationsState)).toHaveLength(2);
    // Both use one request.
    await waitFor(() => expect(mocks.calls['registrations/getRegistrations']).toHaveBeenCalledTimes(1));
  });
});

describe('moving a registration to another class', () => {
  const original = { id: 'a', status: 'cancelled', classId: 'old', movedToRegistrationId: 'c' };
  const registration = { id: 'c', status: 'confirmed', classId: 'new' };
  const move = { id: 'a', targetClassId: 'new', emailCustomer: true };

  it('shows both sides of the move without reloading the list on screen', async () => {
    const { result } = await open();
    mocks.calls['registrations/moveRegistration'] = vi.fn(async () => ({
      data: { original, registration, emailed: true },
    }));
    await act(async () => {
      expect((await result.current.moveRegistration(move)).emailed).toBe(true);
    });
    await waitFor(() =>
      expect(rows(result.current.registrationsState)).toEqual([
        'c:confirmed', 'a:cancelled', 'b:confirmed',
      ])
    );
    expect(mocks.calls['registrations/getRegistrations']).toHaveBeenCalledTimes(1);
  });

  it('keeps the new one off a roster it is not on, and refreshes the one it is', async () => {
    const { wrapper } = queryWrapper();
    const { result } = renderHook(
      () => ({
        from: useRegistrations({ classId: 'old' }),
        to: useRegistrations({ classId: 'new' }),
      }),
      { wrapper }
    );
    await waitFor(() => expect(rows(result.current.to.registrationsState)).toHaveLength(2));
    const list = mocks.calls['registrations/getRegistrations'];
    list.mockClear();
    mocks.calls['registrations/moveRegistration'] = vi.fn(async () => ({
      data: { original, registration, emailed: false },
    }));
    await act(() => result.current.from.moveRegistration(move));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
    expect(list.mock.calls[0][0]).toMatchObject({ classId: 'new' });
    expect(rows(result.current.from.registrationsState)).toEqual(['a:cancelled', 'b:confirmed']);
  });

  it('loads the classes only once a registration is being moved', async () => {
    const targets = vi.fn(async () => ({ data: { targets: [{ classId: 'new' }] } }));
    mocks.calls['registrations/getRegistrationMoveTargets'] = targets;
    const { wrapper } = queryWrapper();
    const { result, rerender } = renderHook(
      ({ id }: { id: string | null }) => useRegistrationMoveTargets(id),
      { wrapper, initialProps: { id: null as string | null } }
    );
    expect(result.current.status).toBe('idle');
    expect(targets).not.toHaveBeenCalled();
    rerender({ id: 'a' });
    await waitFor(() =>
      expect(result.current).toEqual({ status: 'success', data: [{ classId: 'new' }] })
    );
  });
});

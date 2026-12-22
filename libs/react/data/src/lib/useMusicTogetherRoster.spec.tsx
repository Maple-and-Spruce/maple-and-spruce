// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  calls: {} as Record<string, ReturnType<typeof vi.fn>>,
}));

vi.mock('firebase/functions', () => ({
  httpsCallable: (_functions: unknown, name: string) => mocks.calls[name],
  httpsCallableFromURL: vi.fn(),
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: vi.fn(),
}));

import { queryWrapper } from './testing/query-wrapper';
import { useMusicTogetherRoster } from './useMusicTogetherRoster';

/**
 * The response as it ACTUALLY arrives in the browser: a callable serializes
 * every Date to an ISO string, even though the response type declares Date.
 * Building the fixture from the declared type is what hid this bug the first
 * time, so this one is deliberately the wire shape.
 */
function wireRosterResponse() {
  return {
    data: {
      section: {
        id: 'sec-1',
        name: 'Thursday Morning',
        sessions: [{ dateTime: '2026-09-10T14:00:00.000Z' }],
        capacityFamilies: 8,
        priceFullCents: 25200,
        installmentPlan: [
          { amountCents: 13200, dueAt: '2026-09-10T14:00:00.000Z' },
        ],
        visible: true,
        enrollmentActive: true,
        createdAt: '2026-08-01T00:00:00.000Z',
        updatedAt: '2026-08-01T00:00:00.000Z',
      },
      entries: [
        {
          registration: {
            id: 'reg-1',
            parentNames: ['Coral Bex'],
            children: [{ name: 'Ari', dob: '2025-11-19T00:00:00.000Z' }],
            paymentPlan: 'installments',
            pricePaidCents: 13200,
            status: 'confirmed',
            createdAt: '2026-08-20T00:00:00.000Z',
            updatedAt: '2026-08-20T00:00:00.000Z',
          },
          charges: [
            {
              id: 'chg-1',
              registrationId: 'reg-1',
              installmentNumber: 2,
              amountCents: 13200,
              dueAt: '2026-10-08T14:00:00.000Z',
              status: 'scheduled',
            },
          ],
          pastDue: false,
        },
      ],
      waitlist: [],
    },
  };
}

describe('useMusicTogetherRoster', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.calls = {
      getMusicTogetherRoster: vi.fn().mockImplementation(async () => wireRosterResponse()),
    };
  });

  it('THE REGRESSION: hydrates the SECTION, not just entries', async () => {
    // An unhydrated section left sessions[].dateTime as strings, which crashed
    // the whole admin page when an admin clicked Cancel / refund —
    // mtRefundCents calls .getTime() on the first session.
    const { result } = renderHook(() => useMusicTogetherRoster('sec-1'), {
      wrapper: queryWrapper().wrapper,
    });

    await waitFor(() =>
      expect(result.current.rosterState.status).toBe('success')
    );

    const state = result.current.rosterState;
    if (state.status !== 'success') throw new Error('expected success');

    expect(state.data.section.sessions[0].dateTime).toBeInstanceOf(Date);
    expect(state.data.section.installmentPlan?.[0].dueAt).toBeInstanceOf(Date);
    expect(state.data.section.createdAt).toBeInstanceOf(Date);
  });

  it('still hydrates entries and their charges', async () => {
    const { result } = renderHook(() => useMusicTogetherRoster('sec-1'), {
      wrapper: queryWrapper().wrapper,
    });

    await waitFor(() =>
      expect(result.current.rosterState.status).toBe('success')
    );
    const state = result.current.rosterState;
    if (state.status !== 'success') throw new Error('expected success');

    const entry = state.data.entries[0];
    expect(entry.registration.children[0].dob).toBeInstanceOf(Date);
    expect(entry.registration.createdAt).toBeInstanceOf(Date);
    expect(entry.charges[0].dueAt).toBeInstanceOf(Date);
  });

  it('stays idle with no section id', async () => {
    const { result } = renderHook(() => useMusicTogetherRoster(undefined), {
      wrapper: queryWrapper().wrapper,
    });

    await waitFor(() =>
      expect(result.current.rosterState.status).toBe('idle')
    );
    expect(mocks.calls.getMusicTogetherRoster).not.toHaveBeenCalled();
  });

  const open = async () => {
    const { client, wrapper } = queryWrapper();
    const view = renderHook(() => useMusicTogetherRoster('sec-1'), { wrapper });
    await waitFor(() => expect(view.result.current.rosterState.status).toBe('success'));
    return { ...view, client };
  };

  it('refunds the amount given, once, then reloads the roster and the family counts', async () => {
    const { result, client } = await open();
    const refreshed = vi.spyOn(client, 'invalidateQueries');
    mocks.calls.cancelMusicTogetherRegistration = vi.fn(async () => ({
      data: { refundCents: 5000, status: 'refunded' },
    }));
    const answer = await act(() => result.current.cancelRegistration('reg-1', 5000));
    expect(answer.refundCents).toBe(5000);
    expect(mocks.calls.cancelMusicTogetherRegistration.mock.calls).toEqual([
      [{ registrationId: 'reg-1', refundCents: 5000 }],
    ]);
    expect(mocks.calls.getMusicTogetherRoster).toHaveBeenCalledTimes(2);
    expect(refreshed).toHaveBeenCalledWith({ queryKey: ['musicTogether', 'sections'] });
  });

  it('tells $0 apart from leaving the amount to the policy', async () => {
    const { result } = await open();
    const cancel = vi.fn(async (_request: unknown) => ({ data: {} }));
    mocks.calls.cancelMusicTogetherRegistration = cancel;
    await act(() => result.current.cancelRegistration('reg-1', 0));
    await act(() => result.current.cancelRegistration('reg-1'));
    expect(cancel.mock.calls.map(([request]) => request)).toEqual([
      { registrationId: 'reg-1', refundCents: 0 },
      { registrationId: 'reg-1' },
    ]);
  });

  it('a refund that went through still succeeds when the roster cannot reload', async () => {
    const { result } = await open();
    mocks.calls.cancelMusicTogetherRegistration = vi.fn(async () => ({ data: { refundCents: 5000 } }));
    mocks.calls.getMusicTogetherRoster = vi.fn().mockRejectedValue(new Error('offline'));
    const answer = await act(() => result.current.cancelRegistration('reg-1', 5000));
    expect(answer.refundCents).toBe(5000);
    await waitFor(() => expect(result.current.rosterState.status).toBe('error'));
  });

  it.each(['cancel', 'waive'])('a failed %s reaches the caller and is not retried', async (which) => {
    const { result } = await open();
    const fails = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('unavailable'), { code: 'functions/unavailable' }));
    mocks.calls.cancelMusicTogetherRegistration = fails;
    mocks.calls.waiveMusicTogetherInstallment = fails;
    await act(async () => {
      await expect(
        which === 'cancel'
          ? result.current.cancelRegistration('reg-1', 5000)
          : result.current.waiveInstallment('chg-1')
      ).rejects.toThrow('unavailable');
    });
    expect(fails).toHaveBeenCalledTimes(1);
    expect(mocks.calls.getMusicTogetherRoster).toHaveBeenCalledTimes(1);
  });

  it('waives one charge with its reason', async () => {
    const { result } = await open();
    mocks.calls.waiveMusicTogetherInstallment = vi.fn(async () => ({ data: { amountCents: 13200 } }));
    await act(() => result.current.waiveInstallment('chg-1', 'Half off'));
    expect(mocks.calls.waiveMusicTogetherInstallment).toHaveBeenCalledWith({
      chargeId: 'chg-1',
      reason: 'Half off',
    });
    expect(mocks.calls.getMusicTogetherRoster).toHaveBeenCalledTimes(2);
  });

  it("drops the families' details once the roster is closed", async () => {
    const { client, unmount } = await open();
    unmount();
    await waitFor(() => expect(client.getQueryCache().getAll()).toHaveLength(0));
  });
});

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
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

import { mtRefundCents, mtSectionFirstSessionAt } from '@maple/ts/domain';
import { musicTogetherApi } from '@maple/ts/firebase/api-contract';
import { queryWrapper } from './testing/query-wrapper';
import { useMusicTogetherRoster } from './useMusicTogetherRoster';

/**
 * The response as it ACTUALLY arrives in the browser: dates as text, with the
 * contract's list of which texts are dates. Building the fixture from the
 * declared type is what hid the refund crash the first time.
 */
function wireRosterResponse() {
  const roster = {
    section: {
      id: 'sec-1',
      name: 'Thursday Morning',
      sessions: [{ dateTime: new Date('2026-09-10T14:00:00.000Z') }],
      capacityFamilies: 8,
      priceFullCents: 25200,
      installmentPlan: [
        { amountCents: 13200, dueAt: new Date('2026-09-10T14:00:00.000Z') },
      ],
      visible: true,
      enrollmentActive: true,
      createdAt: new Date('2026-08-01T00:00:00.000Z'),
      updatedAt: new Date('2026-08-01T00:00:00.000Z'),
    },
    entries: [
      {
        registration: {
          id: 'reg-1',
          parentNames: ['Coral Bex'],
          children: [{ name: 'Ari', dob: new Date('2025-11-19T00:00:00.000Z') }],
          paymentPlan: 'installments',
          pricePaidCents: 13200,
          status: 'confirmed',
          createdAt: new Date('2026-08-20T00:00:00.000Z'),
          updatedAt: new Date('2026-08-20T00:00:00.000Z'),
        },
        charges: [
          {
            id: 'chg-1',
            registrationId: 'reg-1',
            installmentNumber: 2,
            amountCents: 13200,
            dueAt: new Date('2026-10-08T14:00:00.000Z'),
            status: 'scheduled',
          },
        ],
        pastDue: false,
      },
    ],
    waitlist: [],
  };
  return { data: JSON.parse(JSON.stringify(musicTogetherApi.wire.encode(roster))) };
}

describe('useMusicTogetherRoster', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.calls = {
      'musicTogether/getMusicTogetherRoster': vi.fn().mockImplementation(async () => wireRosterResponse()),
    };
  });

  it('THE REGRESSION: gives the SECTION real dates, so a refund can be worked out', async () => {
    // The section once arrived with sessions[].dateTime as text, which crashed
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

    // Before the first class: paid minus the $25 fee. On or after it: nothing.
    const first = mtSectionFirstSessionAt(state.data.section);
    expect(mtRefundCents(13200, first, new Date('2026-09-08T12:00:00Z'))).toBe(10700);
    expect(mtRefundCents(13200, first, new Date('2026-09-10T15:00:00Z'))).toBe(0);
  });

  it('gives entries and their charges real dates', async () => {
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
    expect(mocks.calls['musicTogether/getMusicTogetherRoster']).not.toHaveBeenCalled();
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
    mocks.calls['musicTogetherPayments/cancelMusicTogetherRegistration'] = vi.fn(async () => ({
      data: { refundCents: 5000, status: 'refunded' },
    }));
    const answer = await act(() => result.current.cancelRegistration('reg-1', 5000));
    expect(answer.refundCents).toBe(5000);
    expect(mocks.calls['musicTogetherPayments/cancelMusicTogetherRegistration'].mock.calls).toEqual([
      [{ registrationId: 'reg-1', refundCents: 5000 }],
    ]);
    expect(mocks.calls['musicTogether/getMusicTogetherRoster']).toHaveBeenCalledTimes(2);
    expect(refreshed).toHaveBeenCalledWith({ queryKey: ['musicTogether', 'sections'] });
  });

  it('tells $0 apart from leaving the amount to the policy', async () => {
    const { result } = await open();
    const cancel = vi.fn(async (_request: unknown) => ({ data: {} }));
    mocks.calls['musicTogetherPayments/cancelMusicTogetherRegistration'] = cancel;
    await act(() => result.current.cancelRegistration('reg-1', 0));
    await act(() => result.current.cancelRegistration('reg-1'));
    expect(cancel.mock.calls.map(([request]) => request)).toEqual([
      { registrationId: 'reg-1', refundCents: 0 },
      { registrationId: 'reg-1' },
    ]);
  });

  it('a refund that went through still succeeds when the roster cannot reload', async () => {
    const { result } = await open();
    mocks.calls['musicTogetherPayments/cancelMusicTogetherRegistration'] = vi.fn(async () => ({ data: { refundCents: 5000 } }));
    mocks.calls['musicTogether/getMusicTogetherRoster'] = vi.fn().mockRejectedValue(new Error('offline'));
    const answer = await act(() => result.current.cancelRegistration('reg-1', 5000));
    expect(answer.refundCents).toBe(5000);
    await waitFor(() => expect(result.current.rosterState.status).toBe('error'));
  });

  it.each(['cancel', 'waive'])('a failed %s reaches the caller and is not retried', async (which) => {
    const { result } = await open();
    const fails = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('unavailable'), { code: 'functions/unavailable' }));
    mocks.calls['musicTogetherPayments/cancelMusicTogetherRegistration'] = fails;
    mocks.calls['musicTogether/waiveMusicTogetherInstallment'] = fails;
    await act(async () => {
      await expect(
        which === 'cancel'
          ? result.current.cancelRegistration('reg-1', 5000)
          : result.current.waiveInstallment('chg-1')
      ).rejects.toThrow('unavailable');
    });
    expect(fails).toHaveBeenCalledTimes(1);
    // A failed cancel may have refunded part of it, so the roster reloads.
    await waitFor(() =>
      expect(mocks.calls['musicTogether/getMusicTogetherRoster']).toHaveBeenCalledTimes(
        which === 'cancel' ? 2 : 1
      )
    );
  });

  it('waives one charge with its reason', async () => {
    const { result } = await open();
    mocks.calls['musicTogether/waiveMusicTogetherInstallment'] = vi.fn(async () => ({ data: { amountCents: 13200 } }));
    await act(() => result.current.waiveInstallment('chg-1', 'Half off'));
    expect(mocks.calls['musicTogether/waiveMusicTogetherInstallment']).toHaveBeenCalledWith({
      chargeId: 'chg-1',
      reason: 'Half off',
    });
    expect(mocks.calls['musicTogether/getMusicTogetherRoster']).toHaveBeenCalledTimes(2);
  });

  it("drops the families' details once the roster is closed", async () => {
    const { client, unmount } = await open();
    unmount();
    await waitFor(() => expect(client.getQueryCache().getAll()).toHaveLength(0));
  });
});

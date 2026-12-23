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
import { queryWrapper } from './testing/query-wrapper';
import { useArtistPayouts } from './useArtistPayouts';

/** What the server sends: dates as text, with a list of where they are. */
const sent = (data: unknown) => ({ data: payoutsApi.wire.encode(data) });

const payoutRecord = {
  id: 'payout-1',
  artistId: 'artist-1',
  periodStart: new Date('2026-09-01T04:00:00.000Z'),
  periodEnd: new Date('2026-10-01T03:59:59.999Z'),
  saleCount: 2,
  totalSales: 150,
  totalCommission: 30,
  amountOwed: 120,
  status: 'pending',
  saleIds: ['sale-1', 'sale-2'],
  createdAt: new Date('2026-10-02T12:00:00.000Z'),
  updatedAt: new Date('2026-10-02T12:00:00.000Z'),
};
const paidPayout = { ...payoutRecord, status: 'paid', paidAt: new Date('2026-10-03T12:00:00.000Z') };

describe('useArtistPayouts', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.routes = {
      'payouts/getArtistPayouts': vi.fn().mockResolvedValue(sent({ payouts: [payoutRecord] })),
      'payouts/generateArtistPayout': vi.fn().mockResolvedValue(sent({ payout: payoutRecord })),
      'payouts/markArtistPayoutPaid': vi.fn().mockResolvedValue(sent({ payout: paidPayout })),
    };
  });

  it('loads payouts from the payouts router, filtered, with dates as dates', async () => {
    const { result } = renderHook(() => useArtistPayouts({ artistId: 'artist-1', status: 'pending' }), { wrapper: queryWrapper().wrapper });

    await waitFor(() => expect(result.current.payoutsState.status).toBe('success'));
    expect(mocks.routes['payouts/getArtistPayouts']).toHaveBeenCalledWith({
      artistId: 'artist-1',
      status: 'pending',
    });
    const state = result.current.payoutsState;
    if (state.status !== 'success') throw new Error('expected success');
    expect(state.data[0].periodStart).toEqual(payoutRecord.periodStart);
    expect(state.data[0].paidAt).toBeUndefined();
  });

  it('generates a payout for the period and refreshes the list', async () => {
    const { result } = renderHook(() => useArtistPayouts(), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(result.current.payoutsState.status).toBe('success'));

    const from = new Date('2026-09-01T04:00:00.000Z');
    const to = new Date('2026-10-01T03:59:59.999Z');
    let payout: Awaited<ReturnType<typeof result.current.generatePayout>> | undefined;
    await act(async () => {
      payout = await result.current.generatePayout('artist-1', from, to);
    });

    expect(mocks.routes['payouts/generateArtistPayout']).toHaveBeenCalledWith({
      artistId: 'artist-1',
      periodStart: from.toISOString(),
      periodEnd: to.toISOString(),
    });
    expect(payout?.createdAt).toEqual(payoutRecord.createdAt);
    expect(mocks.routes['payouts/getArtistPayouts']).toHaveBeenCalledTimes(2);
  });

  it('marks a payout paid and refreshes the list', async () => {
    const { result } = renderHook(() => useArtistPayouts(), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(result.current.payoutsState.status).toBe('success'));

    let payout: Awaited<ReturnType<typeof result.current.markAsPaid>> | undefined;
    await act(async () => {
      payout = await result.current.markAsPaid('payout-1', 'check', 'CHK-001');
    });

    expect(mocks.routes['payouts/markArtistPayoutPaid']).toHaveBeenCalledWith({
      payoutId: 'payout-1',
      paymentMethod: 'check',
      paymentReference: 'CHK-001',
    });
    expect(payout?.paidAt).toEqual(paidPayout.paidAt);
    expect(mocks.routes['payouts/getArtistPayouts']).toHaveBeenCalledTimes(2);
  });

  it('reports a failed load as an error, not an empty list', async () => {
    mocks.routes['payouts/getArtistPayouts'].mockRejectedValue(new Error('permission-denied'));

    const { result } = renderHook(() => useArtistPayouts(), { wrapper: queryWrapper().wrapper });

    await waitFor(() =>
      expect(result.current.payoutsState).toEqual({ status: 'error', error: 'permission-denied' })
    );
  });

});

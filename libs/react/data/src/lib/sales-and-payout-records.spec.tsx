// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ calls: {} as Record<string, ReturnType<typeof vi.fn>> }));
vi.mock('firebase/functions', () => ({
  httpsCallable: (_functions: unknown, name: string) => mocks.calls[name],
  httpsCallableFromURL: (_functions: unknown, url: string) => mocks.calls[url],
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (_router: string, name: string) => name,
}));

import { productsApi } from '@maple/ts/firebase/api-contract';
import { queryWrapper } from './testing/query-wrapper';
import { useArtistPayouts } from './useArtistPayouts';
import { useClassInstructorPayouts } from './useClassInstructorPayouts';
import { useSales } from './useSales';

const day = new Date('2026-06-02T00:00:00.000Z');
/** What the server sends: dates as text, with a list of where they are. */
const sent = (data: unknown) => ({ data: productsApi.wire.encode(data) });
/** The kind of error a read would retry once. */
const unavailable = () =>
  Object.assign(new Error('unavailable'), { code: 'functions/unavailable' });

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.calls = {};
});
afterEach(() => vi.restoreAllMocks());

describe('useSales', () => {
  let stored: { id: string; soldAt: Date; createdAt: Date }[];
  const open = async (options = {}) => {
    stored = [{ id: 'old', soldAt: day, createdAt: day }];
    mocks.calls.getSales = vi.fn(async (_request: unknown) => sent({ sales: stored }));
    const view = renderHook(() => useSales(options), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(view.result.current.salesState.status).toBe('success'));
    return view.result;
  };
  const shown = (state: { status: string; data?: { id: string }[] }) =>
    state.status === 'success' ? state.data?.map((s) => s.id) : state.status;

  it('asks for the filters given and gives dates as dates', async () => {
    const result = await open({ artistId: 'a', from: '2026-06-01' });
    expect(mocks.calls.getSales.mock.calls[0][0]).toMatchObject({ artistId: 'a', from: '2026-06-01' });
    const state = result.current.salesState;
    expect(state.status === 'success' && state.data[0].soldAt).toBeInstanceOf(Date);
  });

  it('records a sale once; one outside the filters does not join the totals', async () => {
    const result = await open({ to: '2026-06-03' });
    mocks.calls.recordSale = vi.fn(async () =>
      sent({ sale: { id: 'new', soldAt: new Date('2026-07-01T00:00:00.000Z'), createdAt: day } })
    );
    const sale = await act(() => result.current.recordSale({ productId: 'p' } as never));
    expect(sale.id).toBe('new');
    expect(mocks.calls.recordSale).toHaveBeenCalledTimes(1);
    expect(mocks.calls.getSales).toHaveBeenCalledTimes(2);
    expect(shown(result.current.salesState)).toEqual(['old']);
  });

  it('a recorded sale is not reported as failed because the list could not reload', async () => {
    const result = await open();
    mocks.calls.recordSale = vi.fn(async () =>
      sent({ sale: { id: 'new', soldAt: day, createdAt: day } })
    );
    mocks.calls.getSales = vi.fn().mockRejectedValue(new Error('offline'));
    expect((await act(() => result.current.recordSale({} as never))).id).toBe('new');
    await waitFor(() => expect(result.current.salesState.status).toBe('error'));
  });

  it('a failed sale is sent once and changes nothing', async () => {
    const result = await open();
    mocks.calls.recordSale = vi.fn().mockRejectedValue(unavailable());
    await act(async () => {
      await expect(result.current.recordSale({} as never)).rejects.toThrow('unavailable');
    });
    expect(mocks.calls.recordSale).toHaveBeenCalledTimes(1);
    expect(shown(result.current.salesState)).toEqual(['old']);
  });
});

it('a payout just marked paid does not keep its old status up while the list reloads', async () => {
  const payout = { id: 'p', periodStart: day, periodEnd: day, createdAt: day, updatedAt: day };
  mocks.calls.getArtistPayouts = vi.fn(async () => ({
    data: { payouts: [{ ...payout, status: 'pending' }] },
  }));
  const { result } = renderHook(() => useArtistPayouts(), { wrapper: queryWrapper().wrapper });
  await waitFor(() => expect(result.current.payoutsState.status).toBe('success'));

  let reload!: () => void;
  mocks.calls.getArtistPayouts = vi.fn(async () => {
    await new Promise<void>((resolve) => {
      reload = resolve;
    });
    return { data: { payouts: [{ ...payout, status: 'paid' }] } };
  });
  mocks.calls.markArtistPayoutPaid = vi.fn(async () => ({ data: { payout } }));
  let marking!: Promise<unknown>;
  act(() => {
    marking = result.current.markAsPaid('p', 'check');
  });
  await waitFor(() => expect(reload).toBeDefined());
  expect(result.current.payoutsState.status).toBe('loading');
  await act(async () => {
    reload();
    await marking;
  });
  await waitFor(() => {
    const state = result.current.payoutsState;
    expect(state.status === 'success' && state.data[0].status).toBe('paid');
  });
});

it.each([
  ['markArtistPayoutPaid', () => useArtistPayouts(), (h: ReturnType<typeof useArtistPayouts>) => h.markAsPaid('p', 'cash')],
  ['generateArtistPayout', () => useArtistPayouts(), (h: ReturnType<typeof useArtistPayouts>) => h.generatePayout('a', new Date(), new Date())],
] as const)('a failed %s is sent once and reaches the caller', async (name, use, run) => {
  mocks.calls.getArtistPayouts = vi.fn(async () => ({ data: { payouts: [] } }));
  mocks.calls[name] = vi.fn().mockRejectedValue(unavailable());
  const { result } = renderHook(use, { wrapper: queryWrapper().wrapper });
  await expect(run(result.current)).rejects.toThrow('unavailable');
  expect(mocks.calls[name]).toHaveBeenCalledTimes(1);
});

it.each([
  ['generateClassInstructorStatement', (h: ReturnType<typeof useClassInstructorPayouts>) => h.generateStatement('i')],
  ['markClassInstructorStatementPaid', (h: ReturnType<typeof useClassInstructorPayouts>) => h.markStatementPaid({ id: 's' } as never)],
  ['voidClassInstructorStatement', (h: ReturnType<typeof useClassInstructorPayouts>) => h.voidStatement('s')],
] as const)('a failed %s is sent once and reaches the caller', async (name, run) => {
  mocks.calls.previewClassInstructorPayouts = vi.fn(async () => ({ data: { previews: [] } }));
  mocks.calls.getClassInstructorStatements = vi.fn(async () => ({ data: { statements: [] } }));
  mocks.calls[name] = vi.fn().mockRejectedValue(unavailable());
  const { result } = renderHook(() => useClassInstructorPayouts(), { wrapper: queryWrapper().wrapper });
  await expect(run(result.current)).rejects.toThrow('unavailable');
  expect(mocks.calls[name]).toHaveBeenCalledTimes(1);
});

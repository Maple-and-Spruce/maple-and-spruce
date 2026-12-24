// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  routes: {} as Record<string, ReturnType<typeof vi.fn>>,
}));
vi.mock('firebase/functions', () => ({
  httpsCallableFromURL: (_functions: unknown, url: string) => mocks.routes[url],
  httpsCallable: (_functions: unknown, name: string) => mocks.routes[name],
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (router: string, name: string) => `${router}/${name}`,
}));

import { syncConflictsApi } from '@maple/ts/firebase/api-contract';
import { queryWrapper } from './testing/query-wrapper';
import { useAgreementRequests } from './useAgreementRequests';
import { useAgreementTemplates } from './useAgreementTemplates';
import { useEtsyConnection } from './useEtsyConnection';
import { useEtsyListings } from './useEtsyListings';
import { useSignedAgreement } from './useSignedAgreement';
import { useSyncConflicts } from './useSyncConflicts';
import { useSyncConflictSummary } from './useSyncConflictSummary';
import { useUsers } from './useUsers';

const answer = <T,>(data: T | (() => T)) =>
  vi.fn(async (_request?: unknown) => ({
    data: typeof data === 'function' ? (data as () => T)() : data,
  }));
const render = <T,>(use: () => T) => renderHook(use, { wrapper: queryWrapper().wrapper });
const dataOf = <T,>(state: { status: string; data?: T }) =>
  state.status === 'success' ? state.data : state.status;

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('sync conflicts', () => {
  const detectedAt = new Date('2026-06-02T15:30:00.000Z');
  let stored: { id: string; status: string; detectedAt: Date; resolvedAt?: Date }[];
  /** What the server sends: dates as text, with a list of where they are. */
  const sent = (data: () => unknown) => answer(() => syncConflictsApi.wire.encode(data()));
  beforeEach(() => {
    stored = [{ id: 'c-1', status: 'pending', detectedAt }];
    mocks.routes = {
      'syncConflicts/getSyncConflicts': sent(() => ({ conflicts: stored })),
      'syncConflicts/getSyncConflictSummary': answer(() => ({
        summary: { pending: stored.filter((c) => c.status === 'pending').length },
      })),
      'syncConflicts/resolveSyncConflict': sent(() => {
        stored = [{ id: 'c-1', status: 'resolved', detectedAt, resolvedAt: detectedAt }];
        return { conflict: stored[0] };
      }),
      'syncConflicts/detectSyncConflicts': answer(() => {
        stored = [...stored, { id: 'c-2', status: 'pending', detectedAt }];
        return { detected: 1, updated: 0, conflicts: [] };
      }),
    };
  });

  it('resolving one on the page lowers the badge in the nav', async () => {
    const { result } = render(() => ({ nav: useSyncConflictSummary(), page: useSyncConflicts() }));
    await waitFor(() => expect(dataOf(result.current.nav.summaryState)).toEqual({ pending: 1 }));
    await waitFor(() => expect(result.current.page.conflictsState.status).toBe('success'));
    await act(() => result.current.page.resolveConflict('c-1', 'ignore' as never));
    await waitFor(() => expect(dataOf(result.current.nav.summaryState)).toEqual({ pending: 0 }));
    await waitFor(() =>
      expect(dataOf(result.current.page.conflictsState)).toEqual([
        {
          id: 'c-1',
          status: 'resolved',
          detectedAt,
          resolvedAt: detectedAt,
        },
      ])
    );
  });

  it('brings the detected time back as a date, or the page shows none', async () => {
    const { result } = render(() => useSyncConflicts());
    await waitFor(() => expect(result.current.conflictsState.status).toBe('success'));
    expect(dataOf(result.current.conflictsState)).toEqual([
      { id: 'c-1', status: 'pending', detectedAt },
    ]);
  });

  it('looking for new ones shows them beside the old, and says how many', async () => {
    const { result } = render(() => useSyncConflicts());
    await waitFor(() => expect(result.current.conflictsState.status).toBe('success'));
    expect(result.current.detectingState).toEqual({ status: 'idle' });
    await act(() => result.current.detectConflicts());
    await waitFor(() => expect(dataOf(result.current.detectingState)).toEqual({ detected: 1, updated: 0 }));
    await waitFor(() => expect(dataOf(result.current.conflictsState)).toHaveLength(2));
  });

  it('asks for nothing for someone who is not an admin', () => {
    const { result } = render(() => useSyncConflictSummary(false));
    expect(result.current.summaryState).toEqual({ status: 'idle' });
    expect(mocks.routes['syncConflicts/getSyncConflictSummary']).not.toHaveBeenCalled();
  });
});

describe('agreements', () => {
  it('a new template reaches the active-only list too', async () => {
    let stored = [{ id: 't-1', status: 'active' }];
    mocks.routes = {
      'agreements/getAgreementTemplates': answer(() => ({ templates: stored })),
      'agreements/createAgreementTemplate': answer(() => {
        stored = [...stored, { id: 't-2', status: 'active' }];
        return { template: stored[1] };
      }),
    };
    const { result } = render(() => ({
      all: useAgreementTemplates(),
      active: useAgreementTemplates({ status: 'active' }),
    }));
    await waitFor(() => expect(dataOf(result.current.active.templatesState)).toHaveLength(1));
    await act(() => result.current.all.createTemplate({} as never));
    await waitFor(() => expect(dataOf(result.current.active.templatesState)).toHaveLength(2));
  });

  it("keeps each instructor's requests apart", async () => {
    mocks.routes = {
      'agreements/getAgreementRequests': vi.fn(async ({ instructorId }) => ({
        data: { requests: [{ id: `r-${instructorId}` }] },
      })),
    };
    const { result, rerender } = renderHook(({ id }) => useAgreementRequests({ instructorId: id }), {
      wrapper: queryWrapper().wrapper,
      initialProps: { id: 'one' },
    });
    await waitFor(() => expect(dataOf(result.current.requestsState)).toEqual([{ id: 'r-one' }]));
    rerender({ id: 'two' });
    expect(result.current.requestsState).toEqual({ status: 'loading' });
    await waitFor(() => expect(dataOf(result.current.requestsState)).toEqual([{ id: 'r-two' }]));
  });

  it('a signed agreement is not kept once closed', async () => {
    mocks.routes = {
      'agreements/getSignedAgreement': answer({ agreement: { id: 's-1' }, signatureImageUrl: 'x' }),
    };
    const { client, wrapper } = queryWrapper();
    const { result } = renderHook(() => useSignedAgreement(), { wrapper });
    expect(result.current.detailState).toEqual({ status: 'idle' });
    act(() => result.current.fetchSignedAgreement('s-1'));
    await waitFor(() => expect(result.current.detailState.status).toBe('success'));
    act(() => result.current.clearDetail());
    expect(result.current.detailState).toEqual({ status: 'idle' });
    await waitFor(() => expect(client.getQueryData(['signedAgreement', 's-1'])).toBeUndefined());
  });
});

describe('Etsy', () => {
  it('shows the connection once the sign-in comes back', async () => {
    let connected = false;
    mocks.routes = {
      'etsy/getEtsyConnectionStatus': answer(() => ({ connected })),
      'etsy/etsyAuthCallback': answer(() => {
        connected = true;
        return { shopId: '42' };
      }),
    };
    const { result } = render(() => useEtsyConnection());
    await waitFor(() => expect(dataOf(result.current.connectionState)).toEqual({ connected: false }));
    await act(async () => {
      await expect(result.current.handleCallback('code', 'state')).resolves.toEqual({ shopId: '42' });
    });
    expect(mocks.routes['etsy/etsyAuthCallback']).toHaveBeenCalledWith({ code: 'code', state: 'state' });
    await waitFor(() => expect(dataOf(result.current.callbackState)).toEqual({ shopId: '42' }));
    await waitFor(() => expect(dataOf(result.current.connectionState)).toEqual({ connected: true }));
  });

  it('reports a refused sign-in link in its state and resolves to null', async () => {
    mocks.routes = {
      'etsy/getEtsyConnectionStatus': answer({ connected: false }),
      'etsy/etsyAuthUrl': vi.fn().mockRejectedValue(new Error('internal')),
    };
    const { result } = render(() => useEtsyConnection());
    await act(async () => {
      await expect(result.current.generateAuthUrl()).resolves.toBeNull();
    });
    await waitFor(() =>
      expect(result.current.authUrlState).toEqual({
        status: 'error',
        error: 'Failed to generate auth URL',
      })
    );
  });

  it('has the refreshed listings and total by the time a reload resolves', async () => {
    let listings = [{ id: 'l-1' }];
    mocks.routes = { 'etsy/listEtsyListings': answer(() => ({ listings, total: listings.length })) };
    const { result } = render(() => useEtsyListings());
    expect(result.current.total).toBe(0);
    await waitFor(() => expect(result.current.total).toBe(1));
    listings = [{ id: 'l-1' }, { id: 'l-2' }];
    await act(() => result.current.fetchListings());
    await waitFor(() => expect(result.current.total).toBe(2));
    expect(dataOf(result.current.listingsState)).toHaveLength(2);
  });
});

describe('useUsers', () => {
  it('shows each role change, and dates as dates', async () => {
    const user = { uid: 'u-1', isAdmin: false, roles: [] as string[], createdAt: '2026-01-02T00:00:00Z' };
    const edit = (change: () => void) =>
      answer(() => {
        change();
        return { success: true };
      });
    mocks.routes = {
      'people/listUsers': answer(() => ({
        users: [structuredClone(user)],
        hasMore: true,
        __meta: { values: { 'users.0.createdAt': ['Date'] }, v: 1 },
      })),
      'people/grantAdminRole': edit(() => (user.isAdmin = true)),
      'people/revokeAdminRole': edit(() => (user.isAdmin = false)),
      'people/grantRole': edit(() => (user.roles = ['clerk'])),
      'people/revokeRole': edit(() => (user.roles = [])),
    };
    const { result } = render(() => useUsers());
    const shown = () => dataOf(result.current.usersState)?.[0] as unknown as typeof user;
    await waitFor(() => expect(result.current.usersState.status).toBe('success'));
    expect(shown().createdAt).toEqual(new Date('2026-01-02T00:00:00Z'));
    expect(result.current.hasMore).toBe(true);

    await act(() => result.current.grantAdmin('u-1'));
    await waitFor(() => expect(shown().isAdmin).toBe(true));
    await act(() => result.current.revokeAdmin('u-1'));
    await waitFor(() => expect(shown().isAdmin).toBe(false));
    await act(() => result.current.grantRole('u-1', 'clerk' as never));
    await waitFor(() => expect(shown().roles).toEqual(['clerk']));
    await act(() => result.current.revokeRole('u-1', 'clerk' as never));
    await waitFor(() => expect(shown().roles).toEqual([]));
  });
});

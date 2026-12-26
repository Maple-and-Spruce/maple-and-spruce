// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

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

import { buildSalesSummary } from '@maple/ts/domain';
import { productCatalogApi } from '@maple/ts/firebase/api-contract';
import { queryWrapper } from './testing/query-wrapper';
import { useSalesSummary } from './useSalesSummary';

const ROUTE = 'productCatalog/getSalesSummary';
const asOf = new Date('2026-10-14T19:10:00.000Z');
const summary = buildSalesSummary({ orders: [], classify: () => 'other', now: asOf });

describe('useSalesSummary', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.routes = {
      [ROUTE]: vi.fn().mockResolvedValue({ data: productCatalogApi.wire.encode({ summary, asOf }) }),
    };
  });

  it('loads every period in one request', async () => {
    const { result } = renderHook(() => useSalesSummary(), { wrapper: queryWrapper().wrapper });
    expect(result.current.salesState.status).toBe('loading');
    await waitFor(() =>
      expect(result.current.salesState).toEqual({ status: 'success', data: { summary, asOf } })
    );
    expect(mocks.routes[ROUTE]).toHaveBeenCalledTimes(1);
  });

  it('does not ask Square again when Home is opened again within minutes', async () => {
    const { wrapper } = queryWrapper();
    const first = renderHook(() => useSalesSummary(), { wrapper });
    await waitFor(() => expect(first.result.current.salesState.status).toBe('success'));
    first.unmount();
    const second = renderHook(() => useSalesSummary(), { wrapper });
    expect(second.result.current.salesState.status).toBe('success');
    expect(mocks.routes[ROUTE]).toHaveBeenCalledTimes(1);
  });

  it('reports a failed load as an error', async () => {
    mocks.routes[ROUTE].mockRejectedValue(new Error('Square is down'));
    const { result } = renderHook(() => useSalesSummary(), { wrapper: queryWrapper().wrapper });
    await waitFor(() =>
      expect(result.current.salesState).toEqual({ status: 'error', error: 'Square is down' })
    );
  });
});

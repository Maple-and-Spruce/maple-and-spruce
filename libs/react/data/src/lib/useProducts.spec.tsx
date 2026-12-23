// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  routes: {} as Record<string, ReturnType<typeof vi.fn>>,
  options: {} as Record<string, unknown>,
}));

vi.mock('firebase/functions', () => ({
  httpsCallableFromURL: (_functions: unknown, url: string, options?: unknown) => {
    mocks.options[url] = options;
    return mocks.routes[url];
  },
  httpsCallable: (_functions: unknown, name: string) => mocks.routes[name],
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (router: string, name: string) => `${router}/${name}`,
}));

import { queryWrapper } from './testing/query-wrapper';
import { useEtsyImport } from './useEtsyImport';
import { useEtsyPush } from './useEtsyPush';
import { useProducts } from './useProducts';
import { useSales } from './useSales';
import { useSyncConflicts } from './useSyncConflicts';

interface Row {
  id: string;
  name?: string;
  quantity?: number;
  status?: string;
}
const bowl: Row = { id: 'prod-1', name: 'Walnut bowl', quantity: 3 };
const spoon: Row = { id: 'prod-2', name: 'Maple spoon' };

let stored: Row[];
const loads = () => mocks.routes['products/getProducts'].mock.calls.length;
const answer = (data: unknown, change: () => void = () => undefined) =>
  vi.fn(async () => {
    change();
    return { data };
  });

/** Renders `use` beside a products list, as two parts of one page would be. */
async function loaded<T>(use: () => T) {
  const { result } = renderHook(() => ({ list: useProducts(), other: use() }), {
    wrapper: queryWrapper().wrapper,
  });
  await waitFor(() => expect(result.current.list.productsState.status).toBe('success'));
  const rows = () => {
    const state = result.current.list.productsState;
    return state.status === 'success' ? (state.data as unknown as Row[]) : state.status;
  };
  return { result, rows };
}

describe('useProducts', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stored = [bowl];
    const renamed = { ...bowl, name: 'Cherry bowl' };
    const sellable = { ...bowl, status: 'active' };
    mocks.routes = {
      'products/getProducts': vi.fn(async () => ({ data: { products: stored } })),
      'productCatalog/createProduct': answer({ product: spoon }, () => (stored = [spoon, bowl])),
      'productCatalog/updateProduct': answer({ product: renamed }, () => (stored = [renamed])),
      'productCatalog/makeProductSellable': answer({ product: sellable }, () => (stored = [sellable])),
      'products/deleteProduct': answer({ success: true }, () => (stored = [])),
    };
  });
  afterEach(() => vi.restoreAllMocks());

  it('puts a new product first', async () => {
    const { result, rows } = await loaded(() => null);
    const input = { name: 'Maple spoon', priceCents: 2400, quantity: 3 } as never;
    await act(async () => {
      await expect(result.current.list.createProduct(input)).resolves.toEqual(spoon);
    });
    expect(mocks.routes['productCatalog/createProduct']).toHaveBeenCalledWith(input);
    await waitFor(() => expect(rows()).toEqual([spoon, bowl]));
  });

  it('updates, makes sellable and deletes in place', async () => {
    const { result, rows } = await loaded(() => null);
    await act(() => result.current.list.updateProduct({ id: 'prod-1', name: 'Cherry bowl' } as never));
    await waitFor(() => expect(rows()).toEqual([{ ...bowl, name: 'Cherry bowl' }]));
    await act(() => result.current.list.makeProductSellable('prod-1'));
    await waitFor(() => expect(rows()).toEqual([{ ...bowl, status: 'active' }]));
    await act(() => result.current.list.deleteProduct('prod-1'));
    expect(mocks.routes['products/deleteProduct']).toHaveBeenCalledWith({ id: 'prod-1' });
    await waitFor(() => expect(rows()).toEqual([]));
  });

  it('keeps the same functions between renders, for dependency arrays', async () => {
    const { result } = await loaded(() => null);
    const before = result.current.list.updateProduct;
    await act(() => result.current.list.fetchProducts());
    expect(result.current.list.updateProduct).toBe(before);
  });

  it('shows what a bulk sell really did, even when the call fails', async () => {
    mocks.routes['productCatalog/makeProductsSellable'] = vi.fn(async () => {
      stored = [{ ...bowl, status: 'active' }];
      throw new Error('internal');
    });
    const { result, rows } = await loaded(() => null);
    await act(async () => {
      await expect(result.current.list.makeProductsSellable(false)).rejects.toThrow('internal');
    });
    await waitFor(() => expect(rows()).toEqual([{ ...bowl, status: 'active' }]));
    // A batch takes minutes: the call waits as long as the router allows.
    expect(mocks.options['productCatalog/makeProductsSellable']).toEqual({ timeout: 540_000 });
  });

  it('does not reload after a dry run', async () => {
    mocks.routes['productCatalog/makeProductsSellable'] = answer({ sold: [] });
    mocks.routes['productCatalog/assignRegisterCodes'] = answer({ assigned: ['A01'] });
    const { result } = await loaded(() => null);
    await act(() => result.current.list.makeProductsSellable(true));
    await act(() => result.current.list.assignRegisterCodes(true));
    expect(loads()).toBe(1);
  });

  it.each([
    ['import', 'products/importProducts', { created: ['prod-2'] }, (p: ReturnType<typeof useProducts>) => p.importProducts([])],
    ['split', 'products/splitProduct', {}, (p: ReturnType<typeof useProducts>) => p.splitProduct('prod-1', [])],
    ['code assignment', 'productCatalog/assignRegisterCodes', { assigned: ['A01'] }, (p: ReturnType<typeof useProducts>) => p.assignRegisterCodes(false)],
  ])('has the new list by the time an %s resolves', async (_what, route, data, run) => {
    mocks.routes[route] = answer(data, () => (stored = [spoon]));
    const { result, rows } = await loaded(() => null);
    await act(async () => {
      await run(result.current.list);
    });
    await waitFor(() => expect(rows()).toEqual([spoon]));
  });
});

/** Each of these changes products somewhere other than useProducts. */
describe('products changed elsewhere', () => {
  const soldOne = { ...bowl, quantity: 2 };
  const change = () => {
    stored = [soldOne];
  };
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    stored = [bowl];
    mocks.routes = {
      'products/getProducts': vi.fn(async () => ({ data: { products: stored } })),
      'products/getSales': answer({ sales: [] }),
      'syncConflicts/getSyncConflicts': answer({ conflicts: [] }),
      'syncConflicts/getSyncConflictSummary': answer({ summary: {} }),
      'products/recordSale': answer({ sale: { id: 's-1', soldAt: 0, createdAt: 0 } }, change),
      'etsy/pushProductToEtsy': answer({ success: true }, change),
      'etsy/updateEtsyListing': answer({ success: true }, change),
      'syncConflicts/resolveSyncConflict': answer({ conflict: { id: 'c-1' } }, change),
      importEtsyListings: vi.fn(async () => {
        change();
        throw new Error('deadline-exceeded');
      }),
    };
  });
  afterEach(() => vi.restoreAllMocks());

  it('a recorded sale lowers the stock shown', async () => {
    const { result, rows } = await loaded(() => useSales());
    await act(() => result.current.other.recordSale({} as never));
    await waitFor(() => expect(rows()).toEqual([soldOne]));
  });

  it('an Etsy push and an Etsy update show on the product', async () => {
    const { result, rows } = await loaded(() => useEtsyPush());
    await act(() => result.current.other.pushToEtsy('prod-1'));
    await waitFor(() => expect(rows()).toEqual([soldOne]));
    stored = [bowl];
    mocks.routes['etsy/updateEtsyListing'] = answer({ success: true });
    await act(() => result.current.other.updateEtsyListing('prod-1'));
    await waitFor(() => expect(rows()).toEqual([bowl]));
  });

  it('an Etsy import shows what came in, even when it fails part way', async () => {
    const { result, rows } = await loaded(() => useEtsyImport());
    await act(async () => {
      await expect(result.current.other.importListings({} as never)).rejects.toThrow();
    });
    await waitFor(() => expect(rows()).toEqual([soldOne]));
  });

  it('a resolved sync conflict shows on the product', async () => {
    const { result, rows } = await loaded(() => useSyncConflicts());
    await act(() => result.current.other.resolveConflict('c-1', 'use_square' as never));
    await waitFor(() => expect(rows()).toEqual([soldOne]));
  });
});

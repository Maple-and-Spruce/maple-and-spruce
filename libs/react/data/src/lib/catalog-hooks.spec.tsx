// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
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

import { queryWrapper } from './testing/query-wrapper';
import { useCategories } from './useCategories';
import { useClassCategories } from './useClassCategories';
import { useDiscounts } from './useDiscounts';
import { useInstruments } from './useInstruments';

const first = { id: 'a', name: 'Alpha', order: 1 };
const second = { id: 'b', name: 'Beta', order: 2 };
const third = { id: 'c', name: 'Gamma', order: 3 };

/** Product and class categories are the same hook over different functions. */
describe.each([
  {
    name: 'useCategories',
    prefix: 'products/',
    use: () => {
      const h = useCategories();
      return { state: h.categoriesState, create: h.createCategory, update: h.updateCategory, remove: h.deleteCategory, reorder: h.reorderCategories };
    },
    fn: { get: 'getCategories', create: 'createCategory', update: 'updateCategory', remove: 'deleteCategory', reorder: 'reorderCategories' },
  },
  {
    name: 'useClassCategories',
    prefix: 'classes/',
    use: () => {
      const h = useClassCategories();
      return { state: h.categoriesState, create: h.createClassCategory, update: h.updateClassCategory, remove: h.deleteClassCategory, reorder: h.reorderClassCategories };
    },
    fn: { get: 'getClassCategories', create: 'createClassCategory', update: 'updateClassCategory', remove: 'deleteClassCategory', reorder: 'reorderClassCategories' },
  },
])('$name', ({ prefix, use, fn }) => {
  let stored: { id: string; name: string; order: number }[];
  beforeEach(() => {
    stored = [second, first];
    mocks.routes = {
      [prefix + fn.get]: vi.fn(async () => ({ data: { categories: stored } })),
      [prefix + fn.create]: vi.fn(async () => {
        stored = [...stored, third];
        return { data: { category: third } };
      }),
      [prefix + fn.update]: vi.fn(async () => {
        stored = [{ ...first, order: 9 }, second];
        return { data: { category: stored[0] } };
      }),
      [prefix + fn.remove]: vi.fn(async ({ id }) => {
        stored = stored.filter((c) => c.id !== id);
        return { data: { success: true } };
      }),
      [prefix + fn.reorder]: vi.fn(async ({ categoryIds }) => {
        stored = categoryIds.map((id: string, order: number) => ({
          ...[first, second].find((c) => c.id === id),
          order,
        }));
        return { data: { categories: stored } };
      }),
    };
  });

  const load = async () => {
    const { result } = renderHook(use, { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(result.current.state.status).toBe('success'));
    const ids = () =>
      result.current.state.status === 'success' ? result.current.state.data.map((c) => c.id) : [];
    return { result, ids };
  };

  it('shows them in their set order through every change', async () => {
    const { result, ids } = await load();
    await waitFor(() => expect(ids()).toEqual(['a', 'b']));
    await act(() => result.current.create({} as never));
    await waitFor(() => expect(ids()).toEqual(['a', 'b', 'c']));
    await act(() => result.current.remove('c'));
    await waitFor(() => expect(ids()).toEqual(['a', 'b']));
    await act(() => result.current.update({} as never));
    await waitFor(() => expect(ids()).toEqual(['b', 'a']));
  });

  it('takes the new order from the server', async () => {
    const { result, ids } = await load();
    await act(() => result.current.reorder(['b', 'a']));
    expect(mocks.routes[prefix + fn.reorder]).toHaveBeenCalledWith({ categoryIds: ['b', 'a'] });
    await waitFor(() => expect(ids()).toEqual(['b', 'a']));
  });
});

describe('useDiscounts', () => {
  const shop = { id: 'd-1', code: 'SHOP' };
  const music = { id: 'd-2', code: 'MUSIC' };
  beforeEach(() => {
    const stored: Record<string, { id: string; code: string }[]> = {
      'maple-spruce': [shop],
      'music-together': [music],
    };
    mocks.routes = {
      'discounts/getDiscounts': vi.fn(async ({ program }) => ({
        data: { discounts: stored[program] },
      })),
      'discounts/deleteDiscount': vi.fn(async ({ id }) => {
        for (const p of Object.keys(stored)) stored[p] = stored[p].filter((d) => d.id !== id);
        return { data: { success: true } };
      }),
    };
  });

  it("never shows one program's codes on the other's page", async () => {
    const { result, rerender } = renderHook(
      ({ program }) => useDiscounts({ program: program as never }),
      { wrapper: queryWrapper().wrapper, initialProps: { program: 'maple-spruce' } }
    );
    await waitFor(() =>
      expect(result.current.discountsState).toEqual({ status: 'success', data: [shop] })
    );
    rerender({ program: 'music-together' });
    expect(result.current.discountsState).toEqual({ status: 'loading' });
    await waitFor(() =>
      expect(result.current.discountsState).toEqual({ status: 'success', data: [music] })
    );
    await act(() => result.current.deleteDiscount('d-2'));
    await waitFor(() =>
      expect(result.current.discountsState).toEqual({ status: 'success', data: [] })
    );
  });

  it('gives and takes dates as dates', async () => {
    const at = '2027-01-02T03:04:05.000Z';
    const list = { values: { 'discount.expiresAt': ['Date'] }, v: 1 };
    mocks.routes['discounts/createDiscount'] = vi.fn(async () => ({
      data: { discount: { ...shop, expiresAt: at }, __meta: list },
    }));
    const { result } = renderHook(() => useDiscounts(), {
      wrapper: queryWrapper().wrapper,
    });
    const created = await act(() =>
      result.current.createDiscount({ code: 'SHOP', expiresAt: new Date(at) } as never)
    );
    expect(created.expiresAt).toEqual(new Date(at));
    expect(mocks.routes['discounts/createDiscount']).toHaveBeenCalledWith({
      code: 'SHOP',
      expiresAt: at,
      __meta: { values: { expiresAt: ['Date'] }, v: 1 },
    });
  });
});

describe('useInstruments', () => {
  it('shows the saved list and says when it is saving', async () => {
    let stored = [{ value: 'violin' }];
    let finish!: () => void;
    mocks.routes = {
      'settings/getInstruments': vi.fn(async () => ({ data: { instruments: stored } })),
      'settings/saveInstruments': vi.fn(async ({ instruments }) => {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        stored = instruments;
        return { data: { instruments } };
      }),
    };
    const { result } = renderHook(() => useInstruments(), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(result.current.instrumentsState.status).toBe('success'));

    const next = [{ value: 'violin' }, { value: 'cello' }];
    let saving!: Promise<unknown>;
    act(() => {
      saving = result.current.saveInstruments(next as never);
    });
    await waitFor(() => expect(result.current.isSaving).toBe(true));
    await act(async () => {
      finish();
      await saving;
    });
    await waitFor(() =>
      expect(result.current.instrumentsState).toEqual({ status: 'success', data: next })
    );
    await waitFor(() => expect(result.current.isSaving).toBe(false));
  });
});

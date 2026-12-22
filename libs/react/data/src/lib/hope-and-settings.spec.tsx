// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ calls: {} as Record<string, ReturnType<typeof vi.fn>> }));
vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(),
  httpsCallableFromURL: (_functions: unknown, url: string) => mocks.calls[url],
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (_router: string, name: string) => name,
}));

import { queryWrapper } from './testing/query-wrapper';
import { useBusinessPaymentConfig } from './useBusinessPaymentConfig';
import { useHopeProducts } from './useHopeProducts';
import { useHopeQueue } from './useHopeQueue';
import { useLessonRatesConfig } from './useLessonRatesConfig';
import { usePosLessonAttributions } from './usePosLessonAttributions';
import { usePosLessonConfig } from './usePosLessonConfig';

const day = '2026-06-02T00:00:00.000Z';
/** The kind of error a read would retry once. */
const unavailable = () =>
  Object.assign(new Error('unavailable'), { code: 'functions/unavailable' });
const respond = (data: () => unknown) => vi.fn(async (_request?: unknown) => ({ data: data() }));
const render = <T,>(use: () => T) =>
  renderHook(use, { wrapper: queryWrapper().wrapper }).result;

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.calls = {};
});
afterEach(() => vi.restoreAllMocks());

describe('useHopeQueue', () => {
  let ready: string[];
  beforeEach(() => {
    ready = ['a', 'b'];
    mocks.calls.getHopeQueue = respond(() => ({
      totals: { readyCount: ready.length },
      orders: [{ id: 'o', orderedOn: day, createdAt: day, updatedAt: day }],
      entries: ready.map((id) => ({
        studentId: 's',
        lesson: { id, scheduledAt: day, createdAt: day, updatedAt: day },
      })),
    }));
  });
  const shown = (queue: ReturnType<typeof useHopeQueue>) =>
    queue.queueState.status === 'success'
      ? queue.queueState.data.entries.map((e) => e.lesson.id)
      : queue.queueState.status;

  it('marks only the lessons being recorded, and takes them down until the queue reloads', async () => {
    const result = render(() => useHopeQueue({ studentId: 's' }));
    await waitFor(() => expect(shown(result.current)).toEqual(['a', 'b']));
    let finish!: () => void;
    mocks.calls.recordHopeSubmissions = vi.fn(async (_request: unknown) => {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      ready = ['b'];
      return { data: { recordedLessonIds: ['a'], skipped: [] } };
    });
    let recording!: Promise<unknown>;
    act(() => {
      recording = result.current.recordSubmissions(['a'], 'submitted', { emaReference: 'EMA-1' });
    });
    expect([...result.current.recording]).toEqual(['a']);
    await act(async () => {
      finish();
      await recording;
    });
    await waitFor(() => expect(shown(result.current)).toEqual(['b']));
    expect(result.current.recording.size).toBe(0);
    expect(mocks.calls.recordHopeSubmissions.mock.calls).toEqual([
      [{ lessonIds: ['a'], status: 'submitted', emaReference: 'EMA-1' }],
    ]);
  });

  it('a failed claim is sent once, reaches the page and frees the rows', async () => {
    const result = render(() => useHopeQueue());
    await waitFor(() => expect(shown(result.current)).toEqual(['a', 'b']));
    mocks.calls.recordHopeSubmissions = vi.fn().mockRejectedValue(unavailable());
    await act(async () => {
      await expect(result.current.recordSubmissions(['a'], 'submitted')).rejects.toThrow();
    });
    expect(mocks.calls.recordHopeSubmissions).toHaveBeenCalledTimes(1);
    expect(result.current.recording.size).toBe(0);
    expect(shown(result.current)).toEqual(['a', 'b']);
  });

  it('a new order reloads the queue, since it makes lessons ready to invoice', async () => {
    const result = render(() => useHopeQueue());
    await waitFor(() => expect(shown(result.current)).toHaveLength(2));
    mocks.calls.saveHopeOrder = vi.fn(async () => {
      ready = ['a', 'b', 'c'];
      return { data: { order: { id: 'o' } } };
    });
    await act(() => result.current.saveOrder({} as never));
    await waitFor(() => expect(shown(result.current)).toHaveLength(3));
    expect(result.current.isSavingOrder).toBe(false);
  });

  it('loads nothing for a student who is not on the scholarship', () => {
    const result = render(() => useHopeQueue({ studentId: 's', enabled: false }));
    expect(result.current.queueState).toEqual({ status: 'idle' });
    expect(mocks.calls.getHopeQueue).not.toHaveBeenCalled();
  });
});

it('saving an EMA product keeps the list by name and re-prices the queue', async () => {
  const product = (id: string, name: string) => ({ id, name, createdAt: day, updatedAt: day });
  mocks.calls.getHopeQueue = respond(() => ({ entries: [], orders: [], totals: {} }));
  mocks.calls.getHopeProducts = respond(() => ({ products: [product('v', 'Violin'), product('g', 'Guitar')] }));
  mocks.calls.saveHopeProduct = respond(() => ({ product: product('g', 'Zither') }));
  const result = render(() => ({ products: useHopeProducts(), queue: useHopeQueue() }));
  const names = () => {
    const state = result.current.products.productsState;
    return state.status === 'success' ? state.data.map((p) => p.name) : state.status;
  };
  await waitFor(() => expect(names()).toEqual(['Guitar', 'Violin']));
  await act(() => result.current.products.saveProduct({} as never));
  await waitFor(() => expect(names()).toEqual(['Violin', 'Zither']));
  expect(mocks.calls.getHopeQueue).toHaveBeenCalledTimes(2);
  expect(result.current.products.isSaving).toBe(false);
});

describe('usePosLessonAttributions', () => {
  beforeEach(() => {
    mocks.calls.getPosLessonAttributionSummary = respond(() => ({ summary: { pending: 1 } }));
    mocks.calls.getPosLessonAttributions = respond(() => ({
      attributions: [{ id: 'a', status: 'pending' }, { id: 'b', status: 'pending' }],
    }));
  });
  const open = async () => {
    const result = render(() => usePosLessonAttributions());
    await waitFor(() => expect(result.current.attributionsState.status).toBe('success'));
    return result;
  };
  const shown = (hook: ReturnType<typeof usePosLessonAttributions>) =>
    hook.attributionsState.status === 'success' &&
    hook.attributionsState.data.map((a) => `${a.id}:${a.status}`);

  it('settles a sale against one student, once', async () => {
    const result = await open();
    mocks.calls.resolvePosLessonAttribution = respond(() => ({
      attribution: { id: 'a', status: 'attributed' },
    }));
    await act(() => result.current.resolveAttribution('a', 'attribute', { studentId: 's' }));
    await waitFor(() => expect(shown(result.current)).toEqual(['a:attributed', 'b:pending']));
    expect(mocks.calls.resolvePosLessonAttribution).toHaveBeenCalledTimes(1);
    expect(mocks.calls.resolvePosLessonAttribution.mock.calls[0][0]).toMatchObject({
      attributionId: 'a',
      action: 'attribute',
      studentId: 's',
    });
  });

  it('a failure is not retried and leaves it pending', async () => {
    const result = await open();
    mocks.calls.resolvePosLessonAttribution = vi.fn().mockRejectedValue(unavailable());
    await act(async () => {
      await expect(result.current.resolveAttribution('a', 'dismiss')).rejects.toThrow();
    });
    expect(mocks.calls.resolvePosLessonAttribution).toHaveBeenCalledTimes(1);
    expect(shown(result.current)).toEqual(['a:pending', 'b:pending']);
  });
});

describe('settings', () => {
  it.each([
    [
      'LessonRatesConfig',
      useLessonRatesConfig,
      (h: ReturnType<typeof useLessonRatesConfig>) => h.saveConfig({ '30-min-full': 4000 }),
      { rateByLength: { '30-min-full': 4000 } },
    ],
    [
      'PosLessonConfig',
      usePosLessonConfig,
      (h: ReturnType<typeof usePosLessonConfig>) => h.saveConfig(['item']),
      { lessonCatalogObjectIds: ['item'] },
    ],
    [
      'BusinessPaymentConfig',
      useBusinessPaymentConfig,
      (h: ReturnType<typeof useBusinessPaymentConfig>) => h.saveVenmoHandle('studio'),
      { venmoHandle: 'studio' },
    ],
  ] as const)('%s shows what the server stored, or stays as it was', async (name, use, save, sent) => {
    mocks.calls[`get${name}`] = respond(() => ({ config: { from: 'server' } }));
    const { result } = renderHook(use as () => { configState: { status: string; data?: unknown } }, {
      wrapper: queryWrapper().wrapper,
    });
    const run = () => (save as (hook: unknown) => Promise<unknown>)(result.current);
    await waitFor(() =>
      expect(result.current.configState).toEqual({ status: 'success', data: { from: 'server' } })
    );
    mocks.calls[`update${name}`] = vi.fn().mockRejectedValue(new Error('Not allowed'));
    await act(async () => {
      await expect(run()).rejects.toThrow('Not allowed');
    });
    expect(result.current.configState).toEqual({ status: 'success', data: { from: 'server' } });

    mocks.calls[`update${name}`] = respond(() => ({ config: { from: 'saved' } }));
    await act(run);
    expect(mocks.calls[`update${name}`]).toHaveBeenCalledWith(sent);
    await waitFor(() =>
      expect(result.current.configState).toEqual({ status: 'success', data: { from: 'saved' } })
    );
  });
});

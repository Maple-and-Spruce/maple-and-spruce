// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ routes: {} as Record<string, ReturnType<typeof vi.fn>> }));
vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(),
  httpsCallableFromURL: (_functions: unknown, url: string) => mocks.routes[url],
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (_router: string, name: string) => name,
}));

import { queryWrapper } from './testing/query-wrapper';
import { usePosLessonAttributions } from './usePosLessonAttributions';
import { usePosLessonAttributionSummary } from './usePosLessonAttributionSummary';

it('resolving a sale updates the nav badge, which shares one request with the page', async () => {
  let pending = 2;
  mocks.routes = {
    getPosLessonAttributionSummary: vi.fn(async () => ({ data: { summary: { pending } } })),
    getPosLessonAttributions: vi.fn(async () => ({
      data: { attributions: [{ id: 'a', status: 'pending' }] },
    })),
    resolvePosLessonAttribution: vi.fn(async () => {
      pending = 1;
      return { data: { attribution: { id: 'a', status: 'dismissed' } } };
    }),
  };
  const { result } = renderHook(
    () => ({ badge: usePosLessonAttributionSummary(), page: usePosLessonAttributions() }),
    { wrapper: queryWrapper().wrapper }
  );
  const count = () => {
    const state = result.current.badge.summaryState;
    return state.status === 'success' ? state.data.pending : state.status;
  };
  await waitFor(() => expect(count()).toBe(2));
  expect(mocks.routes.getPosLessonAttributionSummary).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(result.current.page.attributionsState.status).toBe('success'));
  await act(() => result.current.page.resolveAttribution('a', 'dismiss' as never));
  await waitFor(() => expect(count()).toBe(1));
});

it('asks nothing for someone who is not an admin', () => {
  mocks.routes = { getPosLessonAttributionSummary: vi.fn() };
  const { result } = renderHook(() => usePosLessonAttributionSummary(false), {
    wrapper: queryWrapper().wrapper,
  });
  expect(result.current.summaryState).toEqual({ status: 'idle' });
  expect(mocks.routes.getPosLessonAttributionSummary).not.toHaveBeenCalled();
});

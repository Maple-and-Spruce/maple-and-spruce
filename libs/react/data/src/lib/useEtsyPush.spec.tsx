// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ push: vi.fn(), update: vi.fn() }));

vi.mock('firebase/functions', () => ({
  httpsCallableFromURL: (_functions: unknown, url: string) =>
    url === 'etsy/pushProductToEtsy' ? mocks.push : mocks.update,
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (router: string, name: string) => `${router}/${name}`,
}));

import { queryWrapper } from './testing/query-wrapper';
import { useEtsyPush } from './useEtsyPush';

describe('useEtsyPush', () => {
  beforeEach(() => {
    mocks.push.mockReset();
    mocks.update.mockReset();
  });

  it('shows a refusal (success: false) as an error, with its reason (#383)', async () => {
    mocks.push.mockResolvedValue({
      data: { success: false, error: 'Not ready for Etsy yet. Still needs: size.' },
    });
    const { result } = renderHook(() => useEtsyPush(), { wrapper: queryWrapper().wrapper });

    await act(async () => {
      await result.current.pushToEtsy('prod-1');
    });

    expect(result.current.pushState).toEqual({
      status: 'error',
      error: 'Not ready for Etsy yet. Still needs: size.',
    });
  });

  it('keeps a real push as success', async () => {
    mocks.push.mockResolvedValue({ data: { success: true, etsyListingId: '9' } });
    const { result } = renderHook(() => useEtsyPush(), { wrapper: queryWrapper().wrapper });

    await act(async () => {
      await result.current.pushToEtsy('prod-1');
    });

    expect(result.current.pushState.status).toBe('success');
  });

  it('shows a refused update as an error too', async () => {
    mocks.update.mockResolvedValue({ data: { success: false } });
    const { result } = renderHook(() => useEtsyPush(), { wrapper: queryWrapper().wrapper });

    await act(async () => {
      await result.current.updateEtsyListing('prod-1');
    });

    expect(result.current.updateState).toEqual({
      status: 'error',
      error: 'Etsy refused the update',
    });
  });
});

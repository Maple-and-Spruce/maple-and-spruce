// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';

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

import { createQueryClient, DEFAULT_STALE_TIME_MS } from './query-client';
import { useArtists } from './useArtists';

const birch = { id: 'artist-1', name: 'Birch Test' };
const willow = { id: 'artist-2', name: 'Willow Test' };

let client: QueryClient;
let server: { id: string; name: string }[];

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

const names = (hook: ReturnType<typeof useArtists>) =>
  hook.artistsState.status === 'success'
    ? hook.artistsState.data.map((a) => a.name)
    : hook.artistsState.status;

const load = async () => {
  const view = renderHook(() => useArtists(), { wrapper });
  await waitFor(() => expect(view.result.current.artistsState.status).toBe('success'));
  return view;
};

describe('useArtists', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    client = createQueryClient();
    server = [birch, willow];
    mocks.routes = {
      'artists/getArtists': vi.fn(async () => ({ data: { artists: server } })),
      'artists/createArtist': vi.fn(async (input) => {
        const artist = { id: 'artist-3', ...input };
        server = [...server, artist];
        return { data: { artist } };
      }),
      'artists/updateArtist': vi.fn(async (input) => {
        server = server.map((a) => (a.id === input.id ? { ...a, ...input } : a));
        return { data: { artist: server.find((a) => a.id === input.id) } };
      }),
      'artists/deleteArtist': vi.fn(async ({ id }) => {
        server = server.filter((a) => a.id !== id);
        return { data: { success: true } };
      }),
    };
  });

  afterEach(() => {
    client.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('starts loading, then has the artists', async () => {
    const { result } = renderHook(() => useArtists(), { wrapper });
    expect(result.current.artistsState).toEqual({ status: 'loading' });
    await waitFor(() => expect(names(result.current)).toEqual(['Birch Test', 'Willow Test']));
  });

  it('makes one request for two components on screen together', async () => {
    const { result } = renderHook(() => [useArtists(), useArtists()], { wrapper });
    await waitFor(() => expect(names(result.current[1])).toHaveLength(2));
    expect(names(result.current[0])).toEqual(names(result.current[1]));
    expect(mocks.routes['artists/getArtists']).toHaveBeenCalledTimes(1);
  });

  it('shows data at once with no request when a page is reopened soon after', async () => {
    (await load()).unmount();
    const { result } = renderHook(() => useArtists(), { wrapper });
    expect(result.current.artistsState.status).toBe('success');
    expect(mocks.routes['artists/getArtists']).toHaveBeenCalledTimes(1);
  });

  it('shows data at once and refreshes it when a page is reopened later', async () => {
    (await load()).unmount();
    server = [birch];
    const later = Date.now() + DEFAULT_STALE_TIME_MS + 1;
    vi.spyOn(Date, 'now').mockReturnValue(later);

    const { result } = renderHook(() => useArtists(), { wrapper });
    expect(names(result.current)).toHaveLength(2);
    await waitFor(() => expect(names(result.current)).toEqual(['Birch Test']));
  });

  it('does not refetch when the browser tab regains focus', async () => {
    await load();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + DEFAULT_STALE_TIME_MS + 1);
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(mocks.routes['artists/getArtists']).toHaveBeenCalledTimes(1);
  });

  it('shows a new artist in name order everywhere artists are used', async () => {
    const page = await load();
    const other = await load();
    await act(async () => {
      const created = await page.result.current.createArtist({ name: 'Maple Test' } as never);
      expect(created).toMatchObject({ id: 'artist-3' });
    });
    await waitFor(() =>
      expect(names(other.result.current)).toEqual(['Birch Test', 'Maple Test', 'Willow Test'])
    );
  });

  it('updates an artist and keeps the list in name order', async () => {
    const { result } = await load();
    await act(async () => {
      await result.current.updateArtist({ id: 'artist-1', name: 'Yew Test' });
    });
    await waitFor(() => expect(names(result.current)).toEqual(['Willow Test', 'Yew Test']));
  });

  it('drops a deleted artist', async () => {
    const { result } = await load();
    await act(async () => {
      await result.current.deleteArtist('artist-1');
    });
    expect(mocks.routes['artists/deleteArtist']).toHaveBeenCalledWith({ id: 'artist-1' });
    await waitFor(() => expect(names(result.current)).toEqual(['Willow Test']));
  });

  it('keeps a saved change when an older list request finishes after it', async () => {
    const { result } = await load();
    let finishOldRequest!: (value: unknown) => void;
    const oldRequest = new Promise((resolve) => {
      finishOldRequest = resolve;
    });
    const oldList = server;
    mocks.routes['artists/getArtists'].mockReturnValueOnce(oldRequest);
    void client.invalidateQueries({ queryKey: ['artists'] });
    await act(async () => {
      await result.current.deleteArtist('artist-1');
      finishOldRequest({ data: { artists: oldList } });
    });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(names(result.current)).toEqual(['Willow Test']);
  });

  it('rejects a failed write so the form can show it, and leaves the list alone', async () => {
    mocks.routes['artists/createArtist'].mockRejectedValue(new Error('nope'));
    const { result } = await load();
    await act(async () => {
      await expect(result.current.createArtist({ name: 'X' } as never)).rejects.toThrow('nope');
    });
    expect(names(result.current)).toEqual(['Birch Test', 'Willow Test']);
  });

  it('reports a refused load straight away, without retrying', async () => {
    mocks.routes['artists/getArtists'].mockRejectedValue(
      Object.assign(new Error('Admin only'), { code: 'functions/permission-denied' })
    );
    const { result } = renderHook(() => useArtists(), { wrapper });
    await waitFor(() => expect(result.current.artistsState.status).toBe('error'));
    expect(mocks.routes['artists/getArtists']).toHaveBeenCalledTimes(1);
  });

  it('tries once more after a dropped connection', async () => {
    mocks.routes['artists/getArtists'].mockRejectedValueOnce(
      Object.assign(new Error('internal'), { code: 'functions/internal' })
    );
    const { result } = renderHook(() => useArtists(), { wrapper });
    await waitFor(() => expect(names(result.current)).toHaveLength(2), { timeout: 4000 });
    expect(mocks.routes['artists/getArtists']).toHaveBeenCalledTimes(2);
  });

  it('keeps showing the last good list when a background refresh fails', async () => {
    const { result } = await load();
    mocks.routes['artists/getArtists'].mockRejectedValue(new Error('down'));
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['artists'] });
    });
    expect(names(result.current)).toHaveLength(2);
  });
});

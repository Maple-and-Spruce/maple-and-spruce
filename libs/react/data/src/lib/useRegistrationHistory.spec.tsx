// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(),
  httpsCallableFromURL: () => mocks.call,
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: vi.fn(),
}));

import { queryWrapper } from './testing/query-wrapper';
import { useRegistrationHistory } from './useRegistrationHistory';

const entry = (id: string) => ({ id, type: 'cancelled', at: new Date() });

describe('useRegistrationHistory', () => {
  beforeEach(() => {
    mocks.call.mockReset();
  });

  it('fetches nothing until a registration is picked', () => {
    const { result } = renderHook(() => useRegistrationHistory(null), { wrapper: queryWrapper().wrapper });
    expect(result.current.historyState).toEqual({ status: 'idle' });
    expect(mocks.call).not.toHaveBeenCalled();
  });

  it('loads, and refetches on request', async () => {
    mocks.call.mockResolvedValueOnce({ data: { activity: [] } });
    const { result } = renderHook(() => useRegistrationHistory('reg-1'), { wrapper: queryWrapper().wrapper });
    await waitFor(() =>
      expect(result.current.historyState).toEqual({ status: 'success', data: [] })
    );
    mocks.call.mockResolvedValueOnce({ data: { activity: [entry('a')] } });
    await act(() => result.current.refetchHistory());
    await waitFor(() =>
      expect(result.current.historyState).toMatchObject({ data: [{ id: 'a' }] })
    );
  });

  it('reads a response from an older server as empty', async () => {
    mocks.call.mockResolvedValue({ data: {} });
    const { result } = renderHook(() => useRegistrationHistory('reg-1'), { wrapper: queryWrapper().wrapper });
    await waitFor(() =>
      expect(result.current.historyState).toEqual({ status: 'success', data: [] })
    );
  });

  it('says when it fails', async () => {
    mocks.call.mockRejectedValue(new Error('down'));
    const { result } = renderHook(() => useRegistrationHistory('reg-1'), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(result.current.historyState.status).toBe('error'));
  });

  it("never shows a slow registration's history on the next one", async () => {
    const first: { resolve?: (value: unknown) => void } = {};
    const firstAnswer = new Promise<unknown>((resolve) => {
      first.resolve = resolve;
    });
    mocks.call
      .mockReturnValueOnce(firstAnswer)
      .mockResolvedValueOnce({ data: { activity: [entry('second')] } });
    const { result, rerender } = renderHook(({ id }) => useRegistrationHistory(id), {
      initialProps: { id: 'reg-1' },
      wrapper: queryWrapper().wrapper,
    });
    rerender({ id: 'reg-2' });
    await waitFor(() => expect(result.current.historyState.status).toBe('success'));
    await act(async () => first.resolve?.({ data: { activity: [entry('first')] } }));
    expect(result.current.historyState).toMatchObject({ data: [{ id: 'second' }] });
  });
});

// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({ routes: {} as Record<string, ReturnType<typeof vi.fn>> }));
vi.mock('firebase/functions', () => ({
  httpsCallableFromURL: (_functions: unknown, url: string) => mocks.routes[url],
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (router: string, name: string) => `${router}/${name}`,
}));

import { queryWrapper } from './testing/query-wrapper';
import { useMyWorkShifts } from './useMyWorkShifts';
import { useWorkShifts, useWorkShiftSettings } from './useWorkShifts';

const input = { date: '2026-12-12', startTime: '12:00', endTime: '14:30', kind: 'shop' as const };
const shift = { ...input, id: 's1', status: 'pending' as const };
const route = (name: string, data: unknown) =>
  (mocks.routes[`workShifts/${name}`] = vi.fn().mockResolvedValue({ data }));

beforeEach(() => {
  mocks.routes = {};
});

describe('useMyWorkShifts', () => {
  it('sends the PIN with every call, and forgets it when locked', async () => {
    route('getMyWorkShifts', { shifts: [shift] });
    const save = route('saveMyWorkShift', { shift: { ...shift, endTime: '15:00' } });
    const remove = route('deleteMyWorkShift', { success: true });
    const { result } = renderHook(() => useMyWorkShifts());
    expect(result.current.shiftsState).toEqual({ status: 'idle' });

    await act(() => result.current.unlock('482913'));
    expect(result.current.shiftsState).toEqual({ status: 'success', data: [shift] });

    await act(() => result.current.saveShift(input, 's1'));
    expect(save.mock.calls[0][0]).toMatchObject({ pin: '482913', id: 's1', shift: input });
    expect(result.current.shiftsState).toMatchObject({ data: [{ id: 's1', endTime: '15:00' }] });

    await act(() => result.current.deleteShift('s1'));
    expect(remove.mock.calls[0][0]).toMatchObject({ pin: '482913', id: 's1' });
    expect(result.current.shiftsState).toMatchObject({ data: [] });

    act(() => result.current.lock());
    expect(result.current.shiftsState).toEqual({ status: 'idle' });
    await act(() => result.current.saveShift(input));
    expect(save.mock.calls[1][0]).toMatchObject({ pin: '' });
  });

  it('reloads the list when a change is refused, and still says why', async () => {
    const approved = { ...shift, status: 'approved' as const };
    route('getMyWorkShifts', { shifts: [shift] }).mockResolvedValueOnce({
      data: { shifts: [shift] },
    });
    mocks.routes['workShifts/deleteMyWorkShift'] = vi
      .fn()
      .mockRejectedValue(new Error('already approved'));
    const { result } = renderHook(() => useMyWorkShifts());
    await act(() => result.current.unlock('482913'));
    mocks.routes['workShifts/getMyWorkShifts'].mockResolvedValue({ data: { shifts: [approved] } });

    await act(async () => {
      await expect(result.current.deleteShift('s1')).rejects.toThrow('already approved');
    });
    expect(result.current.shiftsState).toEqual({ status: 'success', data: [approved] });
  });

  it('says why a PIN was refused', async () => {
    mocks.routes['workShifts/getMyWorkShifts'] = vi
      .fn()
      .mockRejectedValue(new Error('That PIN is not right.'));
    const { result } = renderHook(() => useMyWorkShifts());
    await act(() => result.current.unlock('111222'));
    expect(result.current.shiftsState).toEqual({
      status: 'error',
      error: 'That PIN is not right.',
    });
  });
});

describe('useWorkShifts', () => {
  it('reloads after every write, refused or not', async () => {
    const list = route('getWorkShifts', { shifts: [] });
    route('saveWorkShift', { shift });
    route('deleteWorkShift', { success: true });
    mocks.routes['workShifts/approveWorkShift'] = vi.fn().mockRejectedValue(new Error('changed'));
    const { result } = renderHook(() => useWorkShifts(), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(result.current.workShiftsState.status).toBe('success'));

    await act(async () => {
      await result.current.saveShift(input);
    });
    await act(async () => {
      await result.current.deleteShift('s1');
    });
    const updatedAt = new Date('2026-12-12T20:00:00Z');
    await act(async () => {
      await expect(result.current.approveShift({ id: 's1', updatedAt })).rejects.toThrow('changed');
    });
    expect(list).toHaveBeenCalledTimes(4);
  });
});

describe('useWorkShiftSettings', () => {
  it('shows what was saved without losing the team list', async () => {
    const settings = { teamMemberId: 'TM1', rateCents: { shop: 1100, handyman: 1700, lessons: 2300 } };
    route('getWorkShiftSettings', { hasPin: false, teamMembers: [{ id: 'TM1', name: 'Alder' }] });
    route('saveWorkShiftSettings', { hasPin: true, settings });
    const { result } = renderHook(() => useWorkShiftSettings(), {
      wrapper: queryWrapper().wrapper,
    });
    await waitFor(() => expect(result.current.settingsState.status).toBe('success'));
    await act(() => result.current.saveSettings({ ...settings, pin: '482913' }));
    await waitFor(() =>
      expect(result.current.settingsState).toEqual({
        status: 'success',
        data: { hasPin: true, settings, teamMembers: [{ id: 'TM1', name: 'Alder' }] },
      })
    );
  });
});

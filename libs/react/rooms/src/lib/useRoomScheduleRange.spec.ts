// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

const callable = vi.fn();
const urls: string[] = [];
vi.mock('firebase/functions', () => ({
  httpsCallableFromURL: (_functions: unknown, url: string) => {
    urls.push(url);
    return callable;
  },
}));
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => ({}),
  routerCallableUrl: (router: string, route: string) => `${router}/${route}`,
}));

import { calendarApi } from '@maple/ts/firebase/api-contract';
import { queryWrapper } from '@maple/react/data/testing';
import { useRoomScheduleRange } from './useRoomScheduleRange';

afterEach(() => vi.clearAllMocks());
beforeEach(() => vi.clearAllMocks());

const start = new Date(2026, 5, 26, 0, 0);
const end = new Date(2026, 6, 24, 0, 0);

describe('useRoomScheduleRange', () => {
  it('fetches the range and gives windows as Dates, sorted by start', async () => {
    callable.mockResolvedValue({
      data: calendarApi.wire.encode({
        windows: [
          {
            eventId: 'b',
            title: 'Later',
            type: 'event',
            sourceRef: null,
            start: new Date('2026-06-28T20:00:00.000Z'),
            end: new Date('2026-06-28T21:00:00.000Z'),
          },
          {
            eventId: 'a',
            title: 'Earlier',
            type: 'lesson',
            sourceRef: 'lessons/x',
            start: new Date('2026-06-26T20:00:00.000Z'),
            end: new Date('2026-06-26T21:00:00.000Z'),
          },
        ],
      }),
    });

    const { result } = renderHook(() => useRoomScheduleRange('spruce', start, end), {
      wrapper: queryWrapper().wrapper,
    });

    await waitFor(() =>
      expect(result.current.roomScheduleState.status).toBe('success'),
    );

    const state = result.current.roomScheduleState;
    if (state.status !== 'success') throw new Error('expected success');
    expect(state.data.map((w) => w.eventId)).toEqual(['a', 'b']);
    expect(state.data[0].start).toBeInstanceOf(Date);
    expect(callable).toHaveBeenCalledWith(
      expect.objectContaining({
        room: 'spruce',
        start: start.toISOString(),
        end: end.toISOString(),
      })
    );
  });

  it('surfaces an error state when the call rejects', async () => {
    callable.mockRejectedValue(new Error('boom'));

    const { result } = renderHook(() => useRoomScheduleRange('spruce', start, end), {
      wrapper: queryWrapper().wrapper,
    });

    await waitFor(() =>
      expect(result.current.roomScheduleState.status).toBe('error'),
    );
    const state = result.current.roomScheduleState;
    if (state.status !== 'error') throw new Error('expected error');
    expect(state.error).toBe('boom');
  });

  it('reads the room schedule from the calendar router', async () => {
    callable.mockResolvedValue({ data: { windows: [] } });
    urls.length = 0;
    renderHook(() => useRoomScheduleRange(
        'spruce',
        new Date('2026-06-21T04:00:00Z'),
        new Date('2026-06-28T04:00:00Z'),
      ), {
      wrapper: queryWrapper().wrapper,
    });
    await waitFor(() => expect(callable).toHaveBeenCalled());
    expect(urls).toContain('calendar/getRoomSchedule');
  });
});

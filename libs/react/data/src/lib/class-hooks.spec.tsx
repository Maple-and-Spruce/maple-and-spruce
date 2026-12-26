// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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

import { calendarApi } from '@maple/ts/firebase/api-contract';
import { queryWrapper } from './testing/query-wrapper';
import { useCalendarEmbedConfig } from './useCalendarEmbedConfig';
import { useCalendarEvents } from './useCalendarEvents';
import { useClasses } from './useClasses';
import { useClassWaitlist } from './useClassWaitlist';
import { useClassWaitlistCounts } from './useClassWaitlistCounts';
import { useRooms } from './useRooms';
import { useRoomWindows } from './useRoomSchedule';
import { useWaitlistFollowUps } from './useWaitlistFollowUps';

const calls = (route: string) => mocks.routes[route].mock.calls.length;
const success = <T,>(data: T) => ({ status: 'success', data });

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('useClasses', () => {
  const on = (id: string, day: number, status = 'published') => ({
    id,
    status,
    sessions: [{ dateTime: `2026-06-0${day}T20:00:00.000Z` }],
  });
  const pottery = on('pottery', 1);
  const weaving = on('weaving', 5);
  let stored: ReturnType<typeof on>[];
  beforeEach(() => {
    stored = [pottery, weaving];
    const save = (change: () => ReturnType<typeof on>) =>
      vi.fn(async () => ({ data: { class: change() } }));
    mocks.routes = {
      'classes/getClasses': vi.fn(async ({ status }) => ({
        data: { classes: stored.filter((c) => !status || c.status === status) },
      })),
      'classes/createClass': save(() => {
        const dyeing = on('dyeing', 3);
        stored = [...stored, dyeing];
        return dyeing;
      }),
      'classes/updateClass': save(() => {
        stored = [on('pottery', 9), weaving];
        return stored[0];
      }),
      'classes/duplicateClass': save(() => {
        const copy = on('copy', 2, 'draft');
        stored = [...stored, copy];
        return copy;
      }),
      'classes/deleteClass': vi.fn(async ({ id }) => {
        stored = stored.filter((c) => c.id !== id);
        return { data: { success: true } };
      }),
    };
  });
  const ids = (hook: ReturnType<typeof useClasses>) =>
    hook.classesState.status === 'success' ? hook.classesState.data.map((c) => c.id) : [];

  it('keeps the soonest class first through every change', async () => {
    const { result } = renderHook(() => useClasses(), { wrapper: queryWrapper().wrapper });
    await waitFor(() => expect(ids(result.current)).toEqual(['pottery', 'weaving']));
    await act(() => result.current.createClass({} as never));
    await waitFor(() => expect(ids(result.current)).toEqual(['pottery', 'dyeing', 'weaving']));
    await act(() => result.current.deleteClass('dyeing'));
    await waitFor(() => expect(ids(result.current)).toEqual(['pottery', 'weaving']));
    await act(() => result.current.updateClass({ id: 'pottery' } as never));
    await waitFor(() => expect(ids(result.current)).toEqual(['weaving', 'pottery']));
  });

  it('a change on one filtered list reaches the others, and only where it belongs', async () => {
    const { result } = renderHook(
      () => ({ all: useClasses(), published: useClasses({ status: 'published' }) }),
      { wrapper: queryWrapper().wrapper }
    );
    await waitFor(() => expect(ids(result.current.all)).toHaveLength(2));
    await waitFor(() => expect(ids(result.current.published)).toHaveLength(2));
    // The copy is a draft: shown under "all", and gone from "published" once reloaded.
    await act(() => result.current.published.duplicateClass('pottery'));
    await waitFor(() => expect(ids(result.current.all)).toEqual(['pottery', 'copy', 'weaving']));
    await waitFor(() => expect(ids(result.current.published)).toEqual(['pottery', 'weaving']));
  });
});

describe('waitlists', () => {
  beforeEach(() => {
    let emailed = false;
    mocks.routes = {
      'classWaitlist/getClassWaitlist': vi.fn(async () => ({ data: { entries: [{ id: 'w-1' }] } })),
      'classWaitlist/getClassWaitlistCounts': vi.fn(async () => ({ data: { counts: { 'c-1': 2 } } })),
      'classWaitlist/getWaitlistFollowUps': vi.fn(async () => ({
        data: { followUps: emailed ? [] : [{ categoryId: 'cat-1' }] },
      })),
      'classWaitlist/sendWaitlistFollowUp': vi.fn(async () => {
        emailed = true;
        return { data: { sent: 1 } };
      }),
    };
  });

  it('waits for a class id, then loads that class', async () => {
    const { result, rerender } = renderHook(({ id }) => useClassWaitlist(id), {
      wrapper: queryWrapper().wrapper,
      initialProps: { id: undefined as string | undefined },
    });
    expect(result.current.waitlistState).toEqual({ status: 'idle' });
    expect(calls('classWaitlist/getClassWaitlist')).toBe(0);
    rerender({ id: 'c-1' });
    await waitFor(() => expect(result.current.waitlistState).toEqual(success([{ id: 'w-1' }])));
    expect(mocks.routes['classWaitlist/getClassWaitlist']).toHaveBeenCalledWith({ classId: 'c-1' });
  });

  it('nobody emailed is still on the list by the time sending resolves', async () => {
    const { result } = renderHook(
      () => ({ counts: useClassWaitlistCounts(), follow: useWaitlistFollowUps() }),
      { wrapper: queryWrapper().wrapper }
    );
    await waitFor(() => expect(result.current.follow.followUpsState.status).toBe('success'));
    await waitFor(() =>
      expect(result.current.counts.waitlistCountsState).toEqual(success({ 'c-1': 2 }))
    );
    await act(async () => {
      await expect(
        result.current.follow.sendFollowUp('cat-1', ['robin@example.com'])
      ).resolves.toEqual({ sent: 1 });
      expect(calls('classWaitlist/getWaitlistFollowUps')).toBe(2);
    });
    await waitFor(() => expect(result.current.follow.followUpsState).toEqual(success([])));
    expect(calls('classWaitlist/getClassWaitlistCounts')).toBe(2);
  });
});

describe('calendar and rooms', () => {
  const booking = (title: string) => ({
    eventId: title,
    title,
    type: 'event',
    sourceRef: null,
    start: new Date('2026-06-21T20:00:00.000Z'),
    end: new Date('2026-06-21T21:00:00.000Z'),
  });
  const day = new Date('2026-06-21T12:00:00.000Z');
  const useDay = (forBooking: boolean) =>
    useRoomWindows({
      room: 'spruce',
      span: ['day', 'june-21'],
      range: () => ({ start: day, end: day }),
      forBooking,
    }).roomScheduleState;
  const titles = (state: ReturnType<typeof useDay>) =>
    state.status === 'success' ? state.data.map((w) => w.title) : state.status;

  let windows: ReturnType<typeof booking>[];
  beforeEach(() => {
    windows = [];
    mocks.routes = {
      'calendar/getRoomSchedule': vi.fn(async () => ({
        data: calendarApi.wire.encode({ windows }),
      })),
      'calendar/getCalendarEvents': vi.fn(async () => ({ data: { calendarEvents: [] } })),
      'calendar/createCalendarEvent': vi.fn(async () => {
        windows = [booking('Recital')];
        return { data: { calendarEvent: { id: 'e-1', startDateTime: day } } };
      }),
      'calendar/getCalendarEmbedConfig': vi.fn(async () => ({ data: { config: { title: 'Old' } } })),
      'calendar/updateCalendarEmbedConfig': vi.fn(async () => ({
        data: { config: { title: 'New' } },
      })),
    };
  });

  it('a booking check never shows an earlier answer while it asks again', async () => {
    const { wrapper } = queryWrapper();
    const first = renderHook(() => useDay(true), { wrapper });
    await waitFor(() => expect(titles(first.result.current)).toEqual([]));
    first.unmount();
    // Someone else takes the room before the form is opened again.
    windows = [booking('Recital')];
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));

    const seen: unknown[] = [];
    const second = renderHook(
      () => {
        const state = useDay(true);
        seen.push(titles(state));
        return state;
      },
      { wrapper }
    );
    await waitFor(() => expect(titles(second.result.current)).toEqual(['Recital']));
    expect(seen).not.toContainEqual([]);
    expect(seen[0]).toBe('loading');
  });

  it('a display shows the earlier answer at once, then the new one', async () => {
    const { wrapper } = queryWrapper();
    const first = renderHook(() => useDay(false), { wrapper });
    await waitFor(() => expect(titles(first.result.current)).toEqual([]));
    first.unmount();
    windows = [booking('Recital')];
    const second = renderHook(() => useDay(false), { wrapper });
    expect(titles(second.result.current)).toEqual([]);
    await waitFor(() => expect(titles(second.result.current)).toEqual(['Recital']));
  });

  it('booking a room shows it as taken on the same page', async () => {
    const { result } = renderHook(
      () => ({ events: useCalendarEvents(), day: useDay(true) }),
      { wrapper: queryWrapper().wrapper }
    );
    await waitFor(() => expect(titles(result.current.day)).toEqual([]));
    await act(() => result.current.events.createCalendarEvent({} as never));
    await waitFor(() => expect(titles(result.current.day)).toEqual(['Recital']));
  });

  it('shows a room as soon as it is added or renamed', async () => {
    const at = '2026-06-01T00:00:00.000Z';
    let rooms = [{ id: 'spruce', name: 'Spruce Room', active: true, createdAt: at, updatedAt: at }];
    const loft = { ...rooms[0], id: 'r-1', name: 'Loft' };
    mocks.routes = {
      'calendar/getRooms': vi.fn(async () => ({ data: { rooms } })),
      'calendar/createRoom': vi.fn(async () => {
        rooms = [...rooms, loft];
        return { data: { room: loft } };
      }),
      'calendar/updateRoom': vi.fn(async () => {
        rooms = [rooms[0], { ...loft, name: 'Barn' }];
        return { data: { room: rooms[1] } };
      }),
    };
    const { result } = renderHook(() => useRooms(), { wrapper: queryWrapper().wrapper });
    const names = () => {
      const { roomsState } = result.current;
      return roomsState.status === 'success' ? roomsState.data.map((r) => r.name) : [];
    };
    await waitFor(() => expect(names()).toEqual(['Spruce Room']));
    await act(() => result.current.createRoom({ name: 'Loft' }));
    await waitFor(() => expect(names()).toEqual(['Spruce Room', 'Loft']));
    await act(() => result.current.updateRoom({ id: 'r-1', name: 'Barn' }));
    await waitFor(() => expect(names()).toEqual(['Spruce Room', 'Barn']));
  });

  it('shows saved embed settings from the answer, without asking again', async () => {
    const { result } = renderHook(() => useCalendarEmbedConfig(), {
      wrapper: queryWrapper().wrapper,
    });
    await waitFor(() => expect(result.current.configState).toEqual(success({ title: 'Old' })));
    await act(() => result.current.updateSettings({}));
    await waitFor(() => expect(result.current.configState).toEqual(success({ title: 'New' })));
    expect(calls('calendar/getCalendarEmbedConfig')).toBe(1);
  });
});

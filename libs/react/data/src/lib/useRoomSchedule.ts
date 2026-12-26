'use client';

import { useQuery } from '@tanstack/react-query';
import type { RoomId, RoomBusyWindow } from '@maple/ts/domain';
import { calendarApi, createClient } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const api = createClient(calendarApi, callRoute);

/** Prefix of every room schedule query. */
export const ROOM_SCHEDULE_KEY = ['roomSchedule'];

/** The local calendar day, for keys: the clock ticking must not start a new request. */
export const localDayKey = (d: Date): string =>
  `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

async function fetchRoomWindows(room: RoomId, start: Date, end: Date): Promise<RoomBusyWindow[]> {
  const { windows } = await api.getRoomSchedule({ room, start, end });
  return windows.sort((a, b) => a.start.getTime() - b.start.getTime());
}

export interface RoomWindowsQuery {
  room: RoomId;
  /** Which stretch of time this is, by day. Changing it starts a new request. */
  span: readonly string[];
  /** The exact times, worked out when the request is made. Null to wait. */
  range: () => { start: Date; end: Date } | null;
  /**
   * For deciding whether a time is free: never show an earlier answer while
   * checking, since the room may have been booked since.
   */
  forBooking?: boolean;
}

/**
 * A room's busy windows over a span, soonest first. Always asks again when
 * opened: classes, lessons and events all book rooms.
 */
export function useRoomWindows({ room, span, range, forBooking = false }: RoomWindowsQuery) {
  const query = useQuery({
    queryKey: [...ROOM_SCHEDULE_KEY, room, forBooking ? 'booking' : 'display', ...span],
    queryFn: () => {
      const times = range();
      return times ? fetchRoomWindows(room, times.start, times.end) : [];
    },
    enabled: range() !== null,
    staleTime: 0,
    ...(forBooking && { gcTime: 0 }),
  });
  return { roomScheduleState: useRequestState(query, 'Failed to fetch room schedule') };
}

/**
 * A room's busy windows for the rest of today, for point-in-time displays (the
 * dashboard "right now" widget).
 */
export function useRoomSchedule(room: RoomId) {
  return useRoomWindows({
    room,
    span: ['today', localDayKey(new Date())],
    range: () => {
      const start = new Date();
      const end = new Date(start);
      end.setHours(23, 59, 59, 999);
      return { start, end };
    },
  });
}

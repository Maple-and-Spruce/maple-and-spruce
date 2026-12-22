'use client';

import { useQuery } from '@tanstack/react-query';
import type { Room, RoomBusyWindow } from '@maple/ts/domain';
import type {
  GetRoomScheduleRequest,
  GetRoomScheduleResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

/** Prefix of every room schedule query. */
export const ROOM_SCHEDULE_KEY = ['roomSchedule'];

/** The local calendar day, for keys: the clock ticking must not start a new request. */
export const localDayKey = (d: Date): string =>
  `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

async function fetchRoomWindows(room: Room, start: Date, end: Date): Promise<RoomBusyWindow[]> {
  const { windows } = await callRoute<GetRoomScheduleRequest, GetRoomScheduleResponse>(
    'calendar', 'getRoomSchedule',
    { room, start: start.toISOString(), end: end.toISOString() }
  );
  return windows
    .map((w) => ({
      eventId: w.eventId,
      title: w.title,
      type: w.type,
      sourceRef: w.sourceRef,
      start: new Date(w.start),
      end: new Date(w.end),
    }))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

export interface RoomWindowsQuery {
  room: Room;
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
export function useRoomSchedule(room: Room) {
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

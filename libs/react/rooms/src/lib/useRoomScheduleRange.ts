'use client';

import type { RoomId } from '@maple/ts/domain';
import { localDayKey, useRoomWindows } from '@maple/react/data/room-schedule';

/**
 * A room's busy windows across an arbitrary date range.
 *
 * Powers the upcoming-schedule agenda (now → several weeks out). Unlike
 * `useRoomScheduleForDate` (one calendar day) and `useRoomSchedule` (rest of
 * today), this queries any span.
 *
 * Requests go by the calendar day of `start` and `end`, so a `start` derived
 * from `new Date()` doesn't ask again on every render as the clock ticks —
 * change the horizon (the `end` day) to fetch a wider range.
 */
export function useRoomScheduleRange(room: RoomId, start: Date, end: Date) {
  return useRoomWindows({
    room,
    span: ['range', localDayKey(start), localDayKey(end)],
    range: () => ({ start, end }),
  });
}

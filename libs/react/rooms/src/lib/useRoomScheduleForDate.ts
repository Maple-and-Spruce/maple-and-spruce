'use client';

import type { RoomId } from '@maple/ts/domain';
import { localDayKey, useRoomWindows } from '@maple/react/data/room-schedule';

/**
 * A room's busy windows for the whole calendar day containing `date`.
 *
 * Powers the day strip and conflict warnings in scheduling dialogs once a
 * date is picked. Unlike `useRoomSchedule` (which is hard-scoped to "now →
 * end of today" for the dashboard widget), this queries an arbitrary day.
 *
 * When `date` is null the hook stays idle and issues no request — so a form
 * can mount it before a date is chosen.
 */
export function useRoomScheduleForDate(room: RoomId, date: Date | null) {
  return useRoomWindows({
    room,
    // By day, so nudging the picked time does not ask again.
    span: ['day', date ? localDayKey(date) : 'none'],
    range: () => {
      if (!date) return null;
      const start = new Date(date);
      start.setHours(0, 0, 0, 0);
      const end = new Date(date);
      end.setHours(23, 59, 59, 999);
      return { start, end };
    },
    forBooking: true,
  });
}

import type { QueryClient } from '@tanstack/react-query';
import { CALENDAR_EVENTS_KEY } from './useCalendarEvents';
import { ROOM_SCHEDULE_KEY } from './useRoomSchedule';

/**
 * Prefix of every query that shows lessons, so booking, moving or cancelling
 * one can refresh them all.
 */
export const LESSONS_KEY = ['lessons'];
export const LESSON_BLOCKS_KEY = ['lessonBlocks'];
export const INBOX_KEY = ['inbox'];

/**
 * Refreshes everything a booked, moved or cancelled lesson shows up in: the
 * lesson lists, the calendar and rooms, the Inbox, and the teaching blocks,
 * since booking can add one.
 */
export async function refreshLessons(queryClient: QueryClient): Promise<void> {
  await Promise.all(
    [
      LESSONS_KEY,
      LESSON_BLOCKS_KEY,
      CALENDAR_EVENTS_KEY,
      ROOM_SCHEDULE_KEY,
      INBOX_KEY,
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey }))
  );
}

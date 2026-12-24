/**
 * Finding a time that fits a lesson block.
 *
 * The schedule dialog used to default to "the next hour from now" and leave the
 * block to object afterwards. Opened on a Saturday, with the teacher's only
 * block on Tuesdays, it showed a warning that the lesson would be refused and
 * offered no way forward. The block knows its own weekday and window, so the
 * dialog should start from a time that already fits, and move there in one
 * click when it doesn't.
 *
 * Dates are walked as calendar days in the shop timezone and turned back into
 * instants through the zone, so a lesson at 4pm stays at 4pm across a DST
 * change.
 */
import type { LessonBlock } from './lesson-block';
import { DEFAULT_LESSON_TIME_ZONE } from './lesson-block';
import { minutesOfDayInZone, zonedDateKey } from './schedule-format';
import { zonedWallClockToInstant } from './student-lesson-schedule';

type BlockWindow = Pick<
  LessonBlock,
  'dayOfWeek' | 'startMinutes' | 'endMinutes' | 'onDate'
>;

/** How far ahead to look before giving up. A weekly block is hit in 7 days. */
const DEFAULT_SEARCH_DAYS = 7 * 8;

function parseDateKey(key: string): { y: number; m: number; d: number } {
  const [y, m, d] = key.split('-').map(Number);
  return { y, m, d };
}

/** Midnight of the instant's calendar day, in the shop timezone. */
export function startOfZonedDay(
  instant: Date,
  timeZone: string = DEFAULT_LESSON_TIME_ZONE
): Date {
  const { y, m, d } = parseDateKey(zonedDateKey(instant, timeZone));
  return zonedWallClockToInstant(y, m, d, 0, timeZone);
}

/**
 * The start minute to use inside a block: the preferred one if the whole
 * lesson fits there, otherwise the block's own start. Undefined when the
 * lesson is longer than the block.
 */
export function startMinutesInBlock(
  block: BlockWindow,
  durationMinutes: number,
  preferredStartMinutes?: number
): number | undefined {
  if (block.startMinutes + durationMinutes > block.endMinutes) return undefined;
  if (
    preferredStartMinutes !== undefined &&
    preferredStartMinutes >= block.startMinutes &&
    preferredStartMinutes + durationMinutes <= block.endMinutes
  ) {
    return preferredStartMinutes;
  }
  return block.startMinutes;
}

/**
 * The first instant at or after `from` where a lesson fits the block.
 *
 * - `preferredStartMinutes` keeps a familiar time (the student's usual slot, or
 *   the time already picked) when it sits inside the window.
 * - `skipDates` (`YYYY-MM-DD`, shop timezone) passes over days the student is
 *   already booked, so a makeup does not land on top of a regular lesson.
 *
 * Returns undefined when nothing fits within the search window: the lesson is
 * longer than the block, a one-off block's date has passed, or every candidate
 * day was skipped.
 */
export function nextTimeInBlock(
  block: BlockWindow,
  params: {
    from: Date;
    durationMinutes: number;
    preferredStartMinutes?: number;
    skipDates?: ReadonlySet<string>;
    searchDays?: number;
  },
  timeZone: string = DEFAULT_LESSON_TIME_ZONE
): Date | undefined {
  const { from, durationMinutes, preferredStartMinutes, skipDates } = params;
  if (Number.isNaN(from.getTime())) return undefined;

  const minutes = startMinutesInBlock(
    block,
    durationMinutes,
    preferredStartMinutes
  );
  if (minutes === undefined) return undefined;

  const { y, m, d } = parseDateKey(zonedDateKey(from, timeZone));
  const searchDays = params.searchDays ?? DEFAULT_SEARCH_DAYS;

  for (let offset = 0; offset <= searchDays; offset++) {
    // Calendar arithmetic in UTC is zone-free: it only names the day.
    const day = new Date(Date.UTC(y, m - 1, d + offset));
    if (day.getUTCDay() !== block.dayOfWeek) continue;
    const key = day.toISOString().slice(0, 10);
    if (block.onDate && key !== block.onDate) continue;
    if (skipDates?.has(key)) continue;

    const candidate = zonedWallClockToInstant(
      day.getUTCFullYear(),
      day.getUTCMonth() + 1,
      day.getUTCDate(),
      minutes,
      timeZone
    );
    if (candidate.getTime() >= from.getTime()) return candidate;
  }
  return undefined;
}

/**
 * Move a chosen time onto the block: the same time of day on the block's next
 * day, or the block's start when that time falls outside the window. Never
 * lands before `now`.
 */
export function snapToBlock(
  current: Date,
  block: BlockWindow,
  params: {
    durationMinutes: number;
    now: Date;
    skipDates?: ReadonlySet<string>;
  },
  timeZone: string = DEFAULT_LESSON_TIME_ZONE
): Date | undefined {
  const dayStart = Number.isNaN(current.getTime())
    ? params.now
    : startOfZonedDay(current, timeZone);
  const from = dayStart.getTime() < params.now.getTime() ? params.now : dayStart;
  return nextTimeInBlock(
    block,
    {
      from,
      durationMinutes: params.durationMinutes,
      preferredStartMinutes: Number.isNaN(current.getTime())
        ? undefined
        : minutesOfDayInZone(current, timeZone),
      skipDates: params.skipDates,
    },
    timeZone
  );
}

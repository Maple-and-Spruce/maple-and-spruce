/**
 * Work shifts: hours a staff member types in on the `/hours` page.
 *
 * A shift waits here as `pending` until an admin approves it, and only then
 * becomes a Square timecard. Dates and times are studio wall-clock text
 * (`YYYY-MM-DD`, `HH:mm`), because that is what the person typed and what the
 * timecard has to say, whatever time zone the device is in.
 *
 * Pay rates are never written in this repo or sent to the public page. They
 * are on the settings record an admin edits.
 */
import { SCHEDULE_TIME_ZONE } from './student-lesson-schedule';
import { minutesOfDayInZone, zonedDateKey } from './schedule-format';

export const WORK_SHIFT_KINDS = ['shop', 'handyman', 'lessons'] as const;
export type WorkShiftKind = (typeof WORK_SHIFT_KINDS)[number];

export const WORK_SHIFT_KIND_LABELS: Record<WorkShiftKind, string> = {
  shop: 'Shop',
  handyman: 'Handyman',
  lessons: 'Lessons',
};

/**
 * - `pending`: waiting for an admin; can still be changed or deleted
 * - `approving`: being sent to Square, or sent with no clear answer. Locked,
 *   so approving again repeats the same request and cannot pay twice
 * - `approved`: on a Square timecard; locked
 */
export type WorkShiftStatus = 'pending' | 'approving' | 'approved';

/** What the person types. */
export interface WorkShiftInput {
  date: string;
  startTime: string;
  endTime: string;
  kind: WorkShiftKind;
  note?: string;
}

/** A shift as the public page sees it: no pay, no Square ids. */
export interface StaffWorkShift extends WorkShiftInput {
  id: string;
  status: WorkShiftStatus;
}

export interface WorkShift extends StaffWorkShift {
  createdAt: Date;
  updatedAt: Date;
  /** Fixed when approval starts, so a retry sends exactly the same timecard. */
  teamMemberId?: string;
  hourlyRateCents?: number;
  approvedAt?: Date;
  approvedByUid?: string;
  squareTimecardId?: string;
}

/**
 * Hourly pay by kind of work. A kind added after the settings were last saved
 * has no rate yet, and its shifts cannot be approved until it gets one.
 */
export type WorkShiftRates = Partial<Record<WorkShiftKind, number>>;

/** Where approved hours go in Square and what they pay. */
export interface WorkShiftPaySettings {
  teamMemberId: string;
  rateCents: WorkShiftRates;
}

/** What a shift pays an hour: the rate it was approved at, else today's. */
export function workShiftRateCents(
  shift: Pick<WorkShift, 'kind' | 'hourlyRateCents'>,
  rates: WorkShiftRates | undefined
): number | undefined {
  return shift.hourlyRateCents ?? rates?.[shift.kind];
}

/** Longest shift the form takes; longer is almost always an AM/PM slip. */
export const WORK_SHIFT_MAX_HOURS = 12;
/** How far back a shift can be entered. */
export const WORK_SHIFT_MAX_AGE_DAYS = 45;
export const WORK_SHIFT_NOTE_MAX_LENGTH = 200;
export const WORK_SHIFT_PIN_LENGTH = 6;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isWorkShiftDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

/** Minutes after midnight, or undefined when it is not `HH:mm`. */
export function workShiftMinutes(time: unknown): number | undefined {
  const match = typeof time === 'string' ? TIME.exec(time) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : undefined;
}

/** Length of a shift in minutes; 0 when the times are missing or reversed. */
export function workShiftDuration(
  shift: Pick<WorkShiftInput, 'startTime' | 'endTime'>
): number {
  const start = workShiftMinutes(shift.startTime);
  const end = workShiftMinutes(shift.endTime);
  return start === undefined || end === undefined ? 0 : Math.max(0, end - start);
}

export function totalWorkShiftMinutes(
  shifts: ReadonlyArray<Pick<WorkShiftInput, 'startTime' | 'endTime'>>
): number {
  return shifts.reduce((sum, shift) => sum + workShiftDuration(shift), 0);
}

/** `3 h 15 min`, `4 h`, `45 min`. */
export function formatWorkMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** `12:30 PM` for `12:30`. */
export function formatWorkShiftTime(time: string): string {
  const minutes = workShiftMinutes(time);
  if (minutes === undefined) return time;
  const hour = Math.floor(minutes / 60);
  const minute = String(minutes % 60).padStart(2, '0');
  return `${hour % 12 === 0 ? 12 : hour % 12}:${minute} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** `Sat, Dec 12` for `2026-12-12`. */
export function formatWorkShiftDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** Another shift the same day whose hours overlap this one's. */
export function findOverlappingWorkShift<T extends WorkShiftInput & { id: string }>(
  shift: WorkShiftInput,
  others: readonly T[],
  ignoreId?: string
): T | undefined {
  // `HH:mm` sorts as text.
  return others.find(
    (other) =>
      other.id !== ignoreId &&
      other.date === shift.date &&
      other.startTime < shift.endTime &&
      shift.startTime < other.endTime
  );
}

/** Today's date and the time right now at the studio. */
export function studioNow(now: Date): { date: string; minutes: number } {
  return {
    date: zonedDateKey(now, SCHEDULE_TIME_ZONE),
    minutes: minutesOfDayInZone(now, SCHEDULE_TIME_ZONE),
  };
}

export function addDaysToDateKey(date: string, days: number): string {
  const day = new Date(`${date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export interface PayPeriod {
  start: string;
  end: string;
}

/** Payroll runs for the 1st to the 15th, and the 16th to the end of the month. */
export function payPeriodFor(date: string): PayPeriod {
  const month = date.slice(0, 7);
  if (Number(date.slice(8, 10)) <= 15) {
    return { start: `${month}-01`, end: `${month}-15` };
  }
  const lastDay = new Date(
    Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)
  ).getUTCDate();
  return { start: `${month}-16`, end: `${month}-${lastDay}` };
}

/** `Dec 16 to Dec 31`. */
export function formatPayPeriod(period: PayPeriod): string {
  // `Wed, Dec 16` without the weekday.
  const day = (date: string) => formatWorkShiftDate(date).replace(/^\w+, /, '');
  return `${day(period.start)} to ${day(period.end)}`;
}

/** Shifts by pay period, newest period and newest shift first. */
export function groupWorkShiftsByPayPeriod<T extends WorkShiftInput>(
  shifts: readonly T[]
): Array<{ period: PayPeriod; shifts: T[] }> {
  const sorted = [...shifts].sort((a, b) =>
    `${b.date} ${b.startTime}`.localeCompare(`${a.date} ${a.startTime}`)
  );
  const groups: Array<{ period: PayPeriod; shifts: T[] }> = [];
  for (const shift of sorted) {
    const period = payPeriodFor(shift.date);
    const last = groups[groups.length - 1];
    if (last?.period.start === period.start) last.shifts.push(shift);
    else groups.push({ period, shifts: [shift] });
  }
  return groups;
}

/**
 * A studio wall-clock time as RFC 3339 with that day's own offset, the form
 * Square asks for: `2026-12-12T12:00:00-05:00`.
 */
export function studioDateTime(date: string, time: string): string {
  const wall = new Date(`${date}T${time}:00Z`).getTime();
  const offsetAt = (instant: number): number => {
    const at = new Date(instant);
    const shown = new Date(`${zonedDateKey(at, SCHEDULE_TIME_ZONE)}T00:00:00Z`);
    shown.setUTCMinutes(minutesOfDayInZone(at, SCHEDULE_TIME_ZONE));
    return Math.round((shown.getTime() - instant) / 60_000);
  };
  // The offset at the wall time read as UTC can be the wrong side of a clock
  // change, so read it again at the corrected instant.
  const offset = offsetAt(wall - offsetAt(wall) * 60_000);
  const abs = Math.abs(offset);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${date}T${time}:00${offset < 0 ? '-' : '+'}${hh}:${mm}`;
}

const MINUTES_IN_DAY = 24 * 60;
const TIME_STEP_MINUTES = 15;

function toTime(minutes: number): string {
  const hour = String(Math.floor(minutes / 60)).padStart(2, '0');
  return `${hour}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * A time as someone types it (`9`, `930`, `1:15p`, `4:30 PM`, `16:30`) as
 * `HH:mm`, or undefined when it is not one.
 *
 * Without AM or PM, an end time is the next one after `start`; any other time
 * is the one in the studio's day, 7 AM to 6:59 PM. The field writes the answer
 * back with AM or PM, so a wrong guess shows.
 */
export function parseWorkShiftTime(text: string, start?: string): string | undefined {
  const match = /^(\d{1,2})(?::?(\d{2}))?\s*(?:([ap])\.?(?:m\.?)?)?$/i.exec(text.trim());
  if (!match) return undefined;
  const hour = Number(match[1]);
  const minute = Number(match[2] ?? 0);
  const half = match[3]?.toLowerCase();
  if (hour > 23 || minute > 59) return undefined;
  // 13 and up, or a leading zero hour, is already a 24-hour time.
  if (hour > 12 || hour === 0) return half ? undefined : toTime(hour * 60 + minute);

  const morning = (hour % 12) * 60 + minute;
  const evening = morning + MINUTES_IN_DAY / 2;
  if (half) return toTime(half === 'a' ? morning : evening);
  const after = workShiftMinutes(start) ?? 7 * 60 - 1;
  return toTime(morning > after ? morning : evening);
}

/**
 * Times to pick from, every 15 minutes: the studio's day for a start time, or
 * after `start` for an end time. `latest` leaves out times yet to happen.
 */
export function workShiftTimeOptions(start?: string, latest?: number): string[] {
  const startMinutes = workShiftMinutes(start);
  const first =
    startMinutes === undefined
      ? 7 * 60
      : (Math.floor(startMinutes / TIME_STEP_MINUTES) + 1) * TIME_STEP_MINUTES;
  const last = Math.min(
    startMinutes === undefined ? 21 * 60 : startMinutes + WORK_SHIFT_MAX_HOURS * 60,
    MINUTES_IN_DAY - TIME_STEP_MINUTES,
    latest ?? MINUTES_IN_DAY
  );
  const options: string[] = [];
  for (let minutes = first; minutes <= last; minutes += TIME_STEP_MINUTES) {
    options.push(toTime(minutes));
  }
  return options;
}

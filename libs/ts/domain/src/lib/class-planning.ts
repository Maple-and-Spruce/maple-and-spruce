/**
 * Planning the class calendar: which months still need classes, which classes
 * need a push, and what to offer next.
 *
 * David approved these rules on 2026-12-29. The numbers come from 46 classes
 * run May to December 2026; docs/guides/class-calendar-planning.md says what
 * each one rests on.
 *
 * Days are calendar days in the shop's timezone, as `YYYY-MM-DD` keys, so the
 * server (UTC) and the browser agree. Pure, and takes `now`.
 */
import { getBookableCapacity, isPrivateHoursClass } from './class';
import type { Class } from './class';
import { DEFAULT_LESSON_TIME_ZONE } from './lesson-block';
import { minutesOfDayInZone, zonedDateKey } from './schedule-format';

/** Fewer listed classes than this in a month is thin. */
export const MIN_CLASSES_PER_MONTH = 6;
/** A month's classes should be listed this long before its middle. */
export const PUBLISH_LEAD_DAYS = 35;
/** Home asks to plan a month this long before that deadline. */
export const PLAN_AHEAD_DAYS = 14;
/** A new listing needs about this long to sell. */
export const NEW_LISTING_DAYS = 21;
/** A draft is worth publishing from this far out, down to two weeks. */
export const WAITING_DRAFT_DAYS = { from: 35, to: 14 } as const;
/** A class is judged from two weeks out until its last week, when it is on Classes this week. */
export const SLOW_CLASS_DAYS = { from: 14, to: 8 } as const;
/** Series sell early or not at all, so they are judged earlier. */
export const SLOW_SERIES_DAYS = { from: 26, to: 14 } as const;
/** This many meetings makes a class a series; a two-day workshop is not one. */
export const SERIES_MIN_SESSIONS = 3;
/** This many people waiting is enough for another date. */
export const WAITLIST_DEMAND = 6;
/** Where a month is planned: `?month=2027-02`. */
export const CLASS_PLAN_PATH = '/classes/plan';

/**
 * Pottery is never suggested until its safety checks are settled (decision due
 * January 29, 2027). To clear it, set this to false.
 */
export const POTTERY_ON_HOLD: boolean = true;
const POTTERY_NAME = /pottery|wheel|glaz|kiln|studio tour/i;

type PlannedClass = Pick<
  Class,
  | 'id'
  | 'name'
  | 'status'
  | 'format'
  | 'sessions'
  | 'capacity'
  | 'categoryId'
  | 'instructorId'
  | 'durationMinutes'
>;

/** What was decided about one month, shared by everyone at the studio. */
export interface ClassMonthPlan {
  /** `YYYY-MM` */
  month: string;
  /** `YYYY-MM-DD`: Home does not ask about this month before then. */
  quietUntil?: string;
  /** "This is enough": Home does not ask again. */
  settled?: boolean;
  updatedAt: Date;
  updatedByUid?: string;
}

/** Whole days from one date key to another. */
export function daysBetweenKeys(from: string, to: string): number {
  // oxlint-disable-next-line maple/no-day-as-24-hours -- UTC midnights are always 24 hours apart
  return Math.round((Date.parse(to) - Date.parse(from)) / 86400000);
}

export function addDaysToKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** `2027-01` + 1 = `2027-02` */
function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

function lastDayOf(month: string): string {
  return addDaysToKey(`${addMonths(month, 1)}-01`, -1);
}

/** 0 = Sunday, for a date key. */
function weekdayOfKey(key: string): number {
  return new Date(`${key}T00:00:00Z`).getUTCDay();
}

/** "February" */
export function planMonthName(month: string): string {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    timeZone: 'UTC',
  });
}

/** "Mon, Jan 11" for a date key. */
export function formatDateKey(key: string): string {
  return new Date(`${key}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function classPlanHref(month: string): string {
  return `${CLASS_PLAN_PATH}?month=${month}`;
}

export function isClassOnHold(cls: Pick<Class, 'name'>): boolean {
  return POTTERY_ON_HOLD && POTTERY_NAME.test(cls.name);
}

/** A class's first session, whether or not it has passed. */
export function firstSessionOf(cls: Pick<Class, 'sessions'>): Date | undefined {
  const times = (cls.sessions ?? []).map((s) => new Date(s.dateTime).getTime());
  return times.length > 0 ? new Date(Math.min(...times)) : undefined;
}

/** Classes people book by the seat. Private hours are booked by groups, so they never count. */
function isSeatClass(cls: Pick<Class, 'format'>): boolean {
  return !isPrivateHoursClass(cls);
}

function isListed(cls: Pick<Class, 'status'>): boolean {
  return cls.status === 'published' || cls.status === 'completed';
}

/** A class counts in the month it starts. */
export function classesStartingIn<T extends Pick<Class, 'sessions' | 'format'>>(
  classes: ReadonlyArray<T>,
  month: string,
  timeZone: string = DEFAULT_LESSON_TIME_ZONE
): T[] {
  return classes.filter((c) => {
    const first = firstSessionOf(c);
    return isSeatClass(c) && first !== undefined && zonedDateKey(first, timeZone).startsWith(month);
  });
}

export interface MonthCount {
  month: string;
  name: string;
  listed: number;
}

/** This month and next, or the next two in a month's last week. */
export function upcomingMonthCounts(
  classes: ReadonlyArray<PlannedClass>,
  now: Date,
  timeZone: string = DEFAULT_LESSON_TIME_ZONE
): MonthCount[] {
  const today = zonedDateKey(now, timeZone);
  const current = today.slice(0, 7);
  const first = daysBetweenKeys(today, lastDayOf(current)) < 7 ? addMonths(current, 1) : current;
  return [first, addMonths(first, 1)].map((month) => ({
    month,
    name: planMonthName(month),
    listed: classesStartingIn(classes, month, timeZone).filter(isListed).length,
  }));
}

export interface MonthPrompt extends MonthCount {
  needed: number;
  /** `plan`: time to plan it. `late`: the deadline came and it is still short. */
  phase: 'plan' | 'late';
  /** `YYYY-MM-DD`: list the month's classes by then. */
  deadline: string;
  /** The first date that still leaves time to sell a new class. */
  sellableFrom: string;
}

export function planDeadline(month: string): string {
  return addDaysToKey(`${month}-15`, -PUBLISH_LEAD_DAYS);
}

/** Months short of classes that it is time to do something about, soonest first. */
function shortMonths(
  classes: ReadonlyArray<PlannedClass>,
  now: Date,
  timeZone: string
): MonthPrompt[] {
  const today = zonedDateKey(now, timeZone);
  const prompts: MonthPrompt[] = [];
  for (let ahead = 0; ahead <= 2; ahead++) {
    const month = addMonths(today.slice(0, 7), ahead);
    const deadline = planDeadline(month);
    const daysLeft = daysBetweenKeys(today, deadline);
    if (daysLeft > PLAN_AHEAD_DAYS) continue;
    // Too late to sell anything new in this month.
    if (daysBetweenKeys(today, lastDayOf(month)) < NEW_LISTING_DAYS) continue;
    const listed = classesStartingIn(classes, month, timeZone).filter(isListed).length;
    if (listed >= MIN_CLASSES_PER_MONTH) continue;
    const soonest = addDaysToKey(today, NEW_LISTING_DAYS);
    prompts.push({
      month,
      name: planMonthName(month),
      listed,
      needed: MIN_CLASSES_PER_MONTH - listed,
      phase: daysLeft > 0 ? 'plan' : 'late',
      deadline,
      sellableFrom: soonest > `${month}-01` ? soonest : `${month}-01`,
    });
  }
  return prompts;
}

/**
 * What Home says about the months ahead: at most one question, and the months
 * someone has already set a day for.
 */
export function monthPlanning(
  classes: ReadonlyArray<PlannedClass>,
  plans: ReadonlyArray<ClassMonthPlan>,
  now: Date,
  timeZone: string = DEFAULT_LESSON_TIME_ZONE
): { prompt: MonthPrompt | null; waiting: Array<{ month: string; name: string; until: string }> } {
  const today = zonedDateKey(now, timeZone);
  const byMonth = new Map(plans.map((p) => [p.month, p]));
  const open = shortMonths(classes, now, timeZone).filter((m) => !byMonth.get(m.month)?.settled);
  const isQuiet = (m: MonthPrompt) => (byMonth.get(m.month)?.quietUntil ?? '') > today;
  return {
    prompt: open.find((m) => !isQuiet(m)) ?? null,
    waiting: open.filter(isQuiet).map((m) => ({
      month: m.month,
      name: m.name,
      until: byMonth.get(m.month)?.quietUntil as string,
    })),
  };
}

/** Days "Choose a day" offers: in two days, next Monday, and the deadline. */
export function planningDayChoices(
  prompt: Pick<MonthPrompt, 'deadline'>,
  now: Date,
  timeZone: string = DEFAULT_LESSON_TIME_ZONE
): string[] {
  const today = zonedDateKey(now, timeZone);
  const toMonday = (8 - weekdayOfKey(today)) % 7 || 7;
  const days = [addDaysToKey(today, 2), addDaysToKey(today, toMonday), prompt.deadline];
  return [...new Set(days)].filter((d) => d > today && d <= prompt.deadline).sort();
}

function daysOut(cls: Pick<Class, 'sessions'>, now: Date, timeZone: string): number | undefined {
  const first = firstSessionOf(cls);
  return first && daysBetweenKeys(zonedDateKey(now, timeZone), zonedDateKey(first, timeZone));
}

function within(days: number | undefined, window: { from: number; to: number }): boolean {
  return days !== undefined && days <= window.from && days >= window.to;
}

/** The window a class is judged slow in: earlier for a series. */
export function slowWindowOf(cls: Pick<Class, 'sessions'>): { from: number; to: number } {
  return cls.sessions.length >= SERIES_MIN_SESSIONS ? SLOW_SERIES_DAYS : SLOW_CLASS_DAYS;
}

/** Drafts with a date two to five weeks away. */
export function waitingDrafts<T extends PlannedClass>(
  classes: ReadonlyArray<T>,
  now: Date,
  timeZone: string = DEFAULT_LESSON_TIME_ZONE
): T[] {
  return classes.filter(
    (c) =>
      c.status === 'draft' &&
      isSeatClass(c) &&
      !isClassOnHold(c) &&
      within(daysOut(c, now, timeZone), WAITING_DRAFT_DAYS)
  );
}

/** Published classes at the point their kind should be selling: worth counting seats for. */
export function classesToJudge<T extends PlannedClass>(
  classes: ReadonlyArray<T>,
  now: Date,
  timeZone: string = DEFAULT_LESSON_TIME_ZONE
): T[] {
  return classes.filter(
    (c) =>
      c.status === 'published' &&
      isSeatClass(c) &&
      within(daysOut(c, now, timeZone), slowWindowOf(c))
  );
}

/** Of those, the ones under half full. */
export function slowClasses<T extends PlannedClass>(
  classes: ReadonlyArray<T>,
  heldSeats: ReadonlyMap<string, number>,
  now: Date,
  timeZone: string = DEFAULT_LESSON_TIME_ZONE
): T[] {
  return classesToJudge(classes, now, timeZone).filter(
    (c) => (heldSeats.get(c.id) ?? 0) < getBookableCapacity(c) / 2
  );
}

/** The classes whose seats have to be counted to know any of this. */
export function calendarSeatChecks<T extends PlannedClass>(
  classes: ReadonlyArray<T>,
  waiting: ReadonlyMap<string, number>,
  now: Date,
  timeZone: string = DEFAULT_LESSON_TIME_ZONE
): T[] {
  return [
    ...new Set([
      ...classesToJudge(classes, now, timeZone),
      ...classesForDemandCheck(classes, waiting, now),
    ]),
  ];
}

function sameKind(a: PlannedClass, b: PlannedClass): boolean {
  return a.categoryId ? a.categoryId === b.categoryId : a.name === b.name;
}

function upcomingPublished<T extends PlannedClass>(classes: ReadonlyArray<T>, now: Date): T[] {
  return classes.filter((c) => {
    const first = firstSessionOf(c);
    return c.status === 'published' && isSeatClass(c) && first !== undefined && first > now;
  });
}

/** Upcoming classes whose seats decide whether another date is wanted. */
export function classesForDemandCheck<T extends PlannedClass>(
  classes: ReadonlyArray<T>,
  waiting: ReadonlyMap<string, number>,
  now: Date
): T[] {
  const upcoming = upcomingPublished(classes, now);
  const wanted = upcoming.filter((c) => (waiting.get(c.id) ?? 0) >= WAITLIST_DEMAND);
  return upcoming.filter((c) => wanted.some((w) => sameKind(w, c)));
}

/** Full classes with enough people waiting, and no other date of the kind still open. */
export function classesWantedAgain<T extends PlannedClass>(
  classes: ReadonlyArray<T>,
  heldSeats: ReadonlyMap<string, number>,
  waiting: ReadonlyMap<string, number>,
  now: Date
): T[] {
  const upcoming = upcomingPublished(classes, now);
  const isFull = (c: T) => (heldSeats.get(c.id) ?? 0) >= getBookableCapacity(c);
  return upcoming.filter(
    (c) =>
      isFull(c) &&
      (waiting.get(c.id) ?? 0) >= WAITLIST_DEMAND &&
      !isClassOnHold(c) &&
      !upcoming.some((other) => !isFull(other) && sameKind(other, c))
  );
}

// ---------------------------------------------------------------------------
// Ideas for a month
// ---------------------------------------------------------------------------

/** A class that filled at least this much is worth offering again. */
export const IDEA_MIN_FILL = 0.75;
export const IDEA_CAP = 6;
/** Classes about one time of year are left to whoever is planning. */
const SEASONAL_NAME =
  /holiday|christmas|ornament|snowflake|easter|valentine|heart|halloween|pumpkin|gift/i;
/** An evening start, in minutes of the day, for a class last run on a weekend daytime. */
const EVENING_FROM = 16 * 60;
const DEFAULT_START = 18 * 60;

export interface ClassIdea {
  /** The latest run, copied to make the new class. */
  sourceClassId: string;
  name: string;
  instructorId?: string;
  durationMinutes: number;
  /** Past runs, and seats sold across them out of those offered. */
  runs: number;
  sold: number;
  offered: number;
  /** The next run already listed, if any: how it is selling now. */
  upcoming?: { date: string; sold: number; capacity: number };
  /** `YYYY-MM-DD`, a weekday with no class on it. */
  date: string;
  /** `HH:MM`, 24 hour. */
  time: string;
}

/** Weekdays in the month with no class session, that leave time to sell. */
function openWeekdays(
  classes: ReadonlyArray<PlannedClass>,
  month: string,
  today: string,
  timeZone: string
): string[] {
  const taken = new Set(
    classes
      .filter((c) => c.status !== 'cancelled')
      .flatMap((c) => c.sessions.map((s) => zonedDateKey(new Date(s.dateTime), timeZone)))
  );
  const soonest = addDaysToKey(today, NEW_LISTING_DAYS);
  const days: string[] = [];
  for (let d = `${month}-01`; d.startsWith(month); d = addDaysToKey(d, 1)) {
    const weekday = weekdayOfKey(d);
    if (weekday === 0 || weekday === 6 || d < soonest || taken.has(d)) continue;
    days.push(d);
  }
  return days;
}

/**
 * One-session classes that filled well before and are not in the month yet,
 * each on an open weekday spread away from the month's other classes.
 */
export function classIdeas(
  classes: ReadonlyArray<PlannedClass>,
  heldSeats: ReadonlyMap<string, number>,
  month: string,
  now: Date,
  timeZone: string = DEFAULT_LESSON_TIME_ZONE
): ClassIdea[] {
  const inMonth = classesStartingIn(classes, month, timeZone).filter(
    (c) => c.status !== 'cancelled'
  );
  const already = new Set(inMonth.map((c) => c.name));
  const runs = new Map<string, Array<{ cls: PlannedClass; first: Date }>>();
  for (const cls of classes) {
    const first = firstSessionOf(cls);
    if (!first || !isListed(cls) || !isSeatClass(cls) || cls.capacity <= 0) continue;
    if (cls.sessions.length !== 1 || already.has(cls.name)) continue;
    if (isClassOnHold(cls) || SEASONAL_NAME.test(cls.name)) continue;
    runs.set(cls.name, [...(runs.get(cls.name) ?? []), { cls, first }]);
  }

  const held = (c: PlannedClass) => Math.min(heldSeats.get(c.id) ?? 0, c.capacity);
  const candidates = [...runs.values()].flatMap((all) => {
    const sorted = [...all].sort((a, b) => a.first.getTime() - b.first.getTime());
    const past = sorted.filter((r) => r.first < now);
    if (past.length === 0) return [];
    const sold = past.reduce((n, r) => n + held(r.cls), 0);
    const offered = past.reduce((n, r) => n + r.cls.capacity, 0);
    if (sold / offered < IDEA_MIN_FILL) return [];
    const next = sorted.find((r) => r.first >= now);
    return [{ latest: past[past.length - 1], next, runs: past.length, sold, offered }];
  });
  // Best fill first, trusting a few runs more than one.
  const score = (c: { sold: number; offered: number }) => (c.sold + 4) / (c.offered + 8);
  candidates.sort((a, b) => score(b) - score(a));

  const days = openWeekdays(classes, month, zonedDateKey(now, timeZone), timeZone);
  const busy = inMonth.map((c) => zonedDateKey(firstSessionOf(c) as Date, timeZone));
  const ideas: ClassIdea[] = [];
  for (const c of candidates.slice(0, IDEA_CAP)) {
    const room = (d: string) =>
      Math.min(...busy.map((b) => Math.abs(daysBetweenKeys(b, d))), Number.MAX_SAFE_INTEGER);
    const date = days.reduce<string | undefined>(
      (best, d) => (best === undefined || room(d) > room(best) ? d : best),
      undefined
    );
    if (!date) break;
    days.splice(days.indexOf(date), 1);
    busy.push(date);
    const { cls, first } = c.latest;
    const start = minutesOfDayInZone(first, timeZone);
    const minutes = start >= EVENING_FROM ? start : DEFAULT_START;
    ideas.push({
      sourceClassId: cls.id,
      name: cls.name,
      instructorId: cls.instructorId,
      durationMinutes: cls.durationMinutes,
      runs: c.runs,
      sold: c.sold,
      offered: c.offered,
      upcoming: c.next && {
        date: zonedDateKey(c.next.first, timeZone),
        sold: held(c.next.cls),
        capacity: c.next.cls.capacity,
      },
      date,
      time: `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`,
    });
  }
  return ideas;
}

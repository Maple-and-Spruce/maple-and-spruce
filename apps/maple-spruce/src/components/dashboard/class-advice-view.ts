/**
 * What the Home dashboard says about the class calendar: when it is getting
 * thin, and what to do next.
 *
 * David approved these rules on 2026-12-29. The numbers come from 46 classes
 * run May to December 2026; see docs/guides/class-calendar-advice.md for what
 * each one rests on. At most one line per rule, and nothing when nothing is
 * needed.
 *
 * Pure, and takes `now`, like the other dashboard view models.
 */
import {
  WAITLIST_FOLLOW_UP_PATH,
  addLocalDays,
  isPrivateHoursClass,
} from '@maple/ts/domain';
import type { Class, Registration, WaitlistFollowUp } from '@maple/ts/domain';
import { registrationCountsByClass } from './dashboard-view';

/** Fewer listed classes than this in a month is thin. */
export const MIN_CLASSES_PER_MONTH = 6;
/** A month's classes should be listed this long before its middle. */
export const PUBLISH_LEAD_DAYS = 35;
/** The thin-month line starts this long before that deadline. */
export const PUBLISH_WARNING_DAYS = 14;
/** A new listing needs about this long to fill, so a month closes this near its end. */
export const LATE_LISTING_DAYS = 21;
/** A draft closer than this has too little time to sell. */
export const DRAFT_MIN_DAYS = 14;
/** Slow is judged from two weeks out; the last week is on Classes this week. */
export const SLOW_CLASS_DAYS = { from: 14, to: 8 } as const;
/** Series sell early or not at all, so they are judged earlier. */
export const SLOW_SERIES_DAYS = { from: 26, to: 14 } as const;
/** This many meetings makes a class a series; a two-day workshop is not one. */
export const SERIES_MIN_SESSIONS = 3;
/** This many people waiting is enough for another date. */
export const WAITLIST_DEMAND = 6;
/** Classes named on one line before "and 2 more". */
const NAMED_CAP = 3;

/**
 * Pottery is not suggested until its safety checks are settled (decision due
 * January 29, 2027). To clear it, set this to false.
 */
export const POTTERY_ON_HOLD = true;
const POTTERY_NAME = /pottery|wheel|glaz|kiln|studio tour/i;

export type ClassAdviceKind = 'thin-month' | 'waiting-draft' | 'slow-class' | 'demand';

export interface ClassAdviceLine {
  kind: ClassAdviceKind;
  title: string;
  detail: string;
  /** Past its deadline, or nearly out of time. */
  urgent: boolean;
  href: string;
  actionLabel: string;
}

export interface ClassAdviceSources {
  classes: ReadonlyArray<Class>;
  registrations: ReadonlyArray<Pick<Registration, 'classId' | 'status' | 'quantity'>>;
  /** People waiting, by class id; null when not known. */
  waitlistCounts: Readonly<Record<string, number>> | null;
  /** Past waitlisters who can be emailed about open classes; null when not known. */
  followUps: ReadonlyArray<WaitlistFollowUp> | null;
  now: Date;
}

interface DatedClass {
  c: Class;
  first: Date;
  daysOut: number;
}

/** Calendar days from `now` to `when`, on the viewer's clock. */
function daysUntil(when: Date, now: Date): number {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  // oxlint-disable-next-line maple/no-day-as-24-hours -- UTC midnights are always 24 hours apart
  return Math.round((day(when) - day(now)) / 86400000);
}

function shortDate(d: Date): string {
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function classesWord(n: number): string {
  return n === 1 ? 'class' : 'classes';
}

/** "A, B, C and 2 more" */
function nameList(names: string[]): string {
  const more = names.length - NAMED_CAP;
  const shown = names.slice(0, NAMED_CAP).join(', ');
  return more > 0 ? `${shown} and ${more} more` : shown;
}

/** Seat classes with a date, soonest first. Private hours are booked by groups, so they never count. */
function datedClasses(classes: ReadonlyArray<Class>, now: Date): DatedClass[] {
  return classes
    .filter((c) => !isPrivateHoursClass(c) && (c.sessions ?? []).length > 0)
    .map((c) => {
      const first = new Date(
        Math.min(...c.sessions.map((s) => new Date(s.dateTime).getTime())),
      );
      return { c, first, daysOut: daysUntil(first, now) };
    })
    .sort((a, b) => a.first.getTime() - b.first.getTime());
}

function onHold(c: Class): boolean {
  return POTTERY_ON_HOLD && POTTERY_NAME.test(c.name);
}

function named({ c, first }: DatedClass): string {
  return `${c.name} (${shortDate(first)})`;
}

interface ThinMonth {
  name: string;
  listed: number;
  needed: number;
  deadline: Date;
  drafts: DatedClass[];
}

/** Months whose classes should be going up now and are short, soonest first. */
function thinMonths(dated: DatedClass[], now: Date): ThinMonth[] {
  const thin: ThinMonth[] = [];
  for (let ahead = 0; ahead <= 2; ahead++) {
    const start = new Date(now.getFullYear(), now.getMonth() + ahead, 1);
    const middle = new Date(start.getFullYear(), start.getMonth(), 15);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
    const deadline = addLocalDays(middle, -PUBLISH_LEAD_DAYS);
    if (daysUntil(deadline, now) > PUBLISH_WARNING_DAYS) continue;
    if (daysUntil(end, now) < LATE_LISTING_DAYS) continue;

    const inMonth = dated.filter(
      ({ first }) =>
        first.getFullYear() === start.getFullYear() &&
        first.getMonth() === start.getMonth(),
    );
    const listed = inMonth.filter(
      ({ c }) => c.status === 'published' || c.status === 'completed',
    ).length;
    if (listed >= MIN_CLASSES_PER_MONTH) continue;
    thin.push({
      name: start.toLocaleDateString('en-US', { month: 'long' }),
      listed,
      needed: MIN_CLASSES_PER_MONTH - listed,
      deadline,
      drafts: inMonth.filter(
        ({ c, daysOut }) =>
          c.status === 'draft' && daysOut >= DRAFT_MIN_DAYS && !onHold(c),
      ),
    });
  }
  return thin;
}

function thinMonthLine(dated: DatedClass[], now: Date): ClassAdviceLine | null {
  const [month, next] = thinMonths(dated, now);
  if (!month) return null;
  const daysLeft = daysUntil(month.deadline, now);
  const parts = [
    `${month.listed} of ${MIN_CLASSES_PER_MONTH} listed.`,
    month.drafts.length > 0
      ? `Start with ${month.drafts.length === 1 ? 'the draft' : 'the drafts'}: ${nameList(month.drafts.map(named))}.`
      : 'Weekday dates fill best, and guest classes count.',
  ];
  if (daysLeft < 0) {
    parts.push(`Dates from ${shortDate(addLocalDays(now, LATE_LISTING_DAYS))} on still have time to fill.`);
  }
  if (next) {
    parts.push(`${next.name} needs ${next.needed} by ${shortDate(next.deadline)}.`);
  }
  return {
    kind: 'thin-month',
    title: `${month.name} needs ${month.needed} more ${classesWord(month.needed)} ${
      daysLeft >= 0 ? `by ${shortDate(month.deadline)}` : 'now'
    }`,
    detail: parts.join(' '),
    urgent: daysLeft < 0,
    ...(month.drafts.length > 0
      ? { href: '/classes', actionLabel: 'Open classes' }
      : { href: '/classes?new=1', actionLabel: 'Add a class' }),
  };
}

function waitingDraftLine(dated: DatedClass[]): ClassAdviceLine | null {
  const drafts = dated.filter(
    ({ c, daysOut }) =>
      c.status === 'draft' &&
      daysOut >= DRAFT_MIN_DAYS &&
      daysOut <= PUBLISH_LEAD_DAYS &&
      !onHold(c),
  );
  if (drafts.length === 0) return null;
  return {
    kind: 'waiting-draft',
    title:
      drafts.length === 1
        ? '1 draft class is waiting to be published'
        : `${drafts.length} draft classes are waiting to be published`,
    detail: `${nameList(drafts.map(named))}. Publish or move the date.`,
    urgent: drafts[0].daysOut < LATE_LISTING_DAYS,
    href: '/classes',
    actionLabel: 'Open classes',
  };
}

/** Published classes under half full at the point their kind should be selling. */
function slowClasses(dated: DatedClass[], seats: Map<string, number>): DatedClass[] {
  return dated.filter(({ c, daysOut }) => {
    if (c.status !== 'published') return false;
    const window =
      c.sessions.length >= SERIES_MIN_SESSIONS ? SLOW_SERIES_DAYS : SLOW_CLASS_DAYS;
    if (daysOut > window.from || daysOut < window.to) return false;
    return (seats.get(c.id) ?? 0) < c.capacity / 2;
  });
}

/** Whether the slow-class line will show, and so needs to know who to email. */
export function hasSlowClass(
  classes: ClassAdviceSources['classes'],
  registrations: ClassAdviceSources['registrations'],
  now: Date,
): boolean {
  return (
    slowClasses(datedClasses(classes, now), registrationCountsByClass(registrations))
      .length > 0
  );
}

function slowClassLine(
  dated: DatedClass[],
  seats: Map<string, number>,
  followUps: ClassAdviceSources['followUps'],
): ClassAdviceLine | null {
  const slow = slowClasses(dated, seats);
  if (slow.length === 0) return null;

  const slowIds = new Set(slow.map(({ c }) => c.id));
  const people = new Set(
    (followUps ?? []).flatMap((f) =>
      f.people
        .filter((p) => p.offers.some((o) => slowIds.has(o.classId)))
        .map((p) => p.email.toLowerCase()),
    ),
  ).size;
  const list = nameList(
    slow.map((s) => `${named(s)} ${seats.get(s.c.id) ?? 0}/${s.c.capacity}`),
  );
  return {
    kind: 'slow-class',
    title:
      slow.length === 1
        ? '1 class is filling slowly'
        : `${slow.length} classes are filling slowly`,
    detail:
      people > 0
        ? `${list}. ${people} ${people === 1 ? 'person' : 'people'} waited for a class like this.`
        : `${list}. Share or post ${slow.length === 1 ? 'it' : 'them'}.`,
    urgent: false,
    ...(people > 0
      ? { href: WAITLIST_FOLLOW_UP_PATH, actionLabel: 'Email waitlist' }
      : slow.length === 1
        ? { href: `/classes/${slow[0].c.id}/roster`, actionLabel: 'View class' }
        : { href: '/classes', actionLabel: 'Open classes' }),
  };
}

function demandLine(
  dated: DatedClass[],
  seats: Map<string, number>,
  waitlistCounts: ClassAdviceSources['waitlistCounts'],
): ClassAdviceLine | null {
  if (!waitlistCounts) return null;
  const upcoming = dated.filter(
    ({ c, daysOut }) => c.status === 'published' && daysOut >= 0,
  );
  const isFull = (c: Class) => (seats.get(c.id) ?? 0) >= c.capacity;
  const sameKind = (a: Class, b: Class) =>
    a.categoryId ? a.categoryId === b.categoryId : a.name === b.name;
  const wanted = upcoming.filter(
    ({ c }) =>
      isFull(c) &&
      (waitlistCounts[c.id] ?? 0) >= WAITLIST_DEMAND &&
      !onHold(c) &&
      !upcoming.some((other) => !isFull(other.c) && sameKind(other.c, c)),
  );
  if (wanted.length === 0) return null;
  return {
    kind: 'demand',
    title:
      wanted.length === 1
        ? 'A full class has enough people waiting for another date'
        : `${wanted.length} full classes have enough people waiting for another date`,
    detail: `${nameList(wanted.map((w) => `${named(w)}, ${waitlistCounts[w.c.id]} waiting`))}.`,
    urgent: false,
    href: '/classes',
    actionLabel: 'Open classes',
  };
}

/** The lines to show, in the order to act on them. Empty when nothing is needed. */
export function buildClassAdvice(sources: ClassAdviceSources): ClassAdviceLine[] {
  const dated = datedClasses(sources.classes, sources.now);
  const seats = registrationCountsByClass(sources.registrations);
  return [
    thinMonthLine(dated, sources.now),
    waitingDraftLine(dated),
    slowClassLine(dated, seats, sources.followUps),
    demandLine(dated, seats, sources.waitlistCounts),
  ].filter((line): line is ClassAdviceLine => line !== null);
}

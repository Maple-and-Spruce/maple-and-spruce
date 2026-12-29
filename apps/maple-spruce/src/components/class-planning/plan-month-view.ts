/** Pure helpers for the month planning page. */
import {
  classIdeas,
  classesStartingIn,
  firstSessionOf,
  formatDateKey,
  isClassOnHold,
  zonedDateKey,
  zonedWallClockToInstant,
} from '@maple/ts/domain';
import type { Class, ClassIdea, Instructor, Registration } from '@maple/ts/domain';

/** Seats sold per class. A no-show paid for the seat, so it counts. */
export function seatsSold(
  registrations: ReadonlyArray<Pick<Registration, 'classId' | 'status' | 'quantity'>>
): Map<string, number> {
  const sold = new Map<string, number>();
  for (const r of registrations) {
    if (r.status !== 'confirmed' && r.status !== 'pending' && r.status !== 'no-show') continue;
    sold.set(r.classId, (sold.get(r.classId) ?? 0) + (r.quantity || 1));
  }
  return sold;
}

export interface PlanMonthView {
  listed: Class[];
  /** Drafts dated in the month, pottery left out while it is on hold. */
  drafts: Class[];
  ideas: ClassIdea[];
}

const byFirst = (a: Class, b: Class) =>
  (firstSessionOf(a)?.getTime() ?? 0) - (firstSessionOf(b)?.getTime() ?? 0);

export function buildPlanMonth(
  classes: ReadonlyArray<Class>,
  registrations: ReadonlyArray<Pick<Registration, 'classId' | 'status' | 'quantity'>>,
  month: string,
  now: Date
): PlanMonthView {
  const inMonth = [...classesStartingIn(classes, month)].sort(byFirst);
  return {
    listed: inMonth.filter((c) => c.status === 'published' || c.status === 'completed'),
    drafts: inMonth.filter((c) => c.status === 'draft' && !isClassOnHold(c)),
    ideas: classIdeas(classes, seatsSold(registrations), month, now),
  };
}

/** "Filled 88% over 8 classes", and how the next run is selling if one is listed. */
export function ideaReason(idea: ClassIdea): string {
  const fill = Math.round((100 * idea.sold) / idea.offered);
  const past =
    idea.runs === 1
      ? `Sold ${idea.sold} of ${idea.offered} seats last time`
      : `Filled ${fill}% over ${idea.runs} classes`;
  return idea.upcoming
    ? `${past}. ${formatDateKey(idea.upcoming.date)} has ${idea.upcoming.sold} of ${idea.upcoming.capacity} so far.`
    : past;
}

function hours(minutes: number): string {
  return `${Number((minutes / 60).toFixed(2))} h`;
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

/** Who teaches, with the hours when it is staff: "Katie, 1.5 h". */
export function ideaTeacher(
  idea: Pick<ClassIdea, 'instructorId' | 'durationMinutes'>,
  instructors: ReadonlyArray<Pick<Instructor, 'id' | 'name' | 'isContractor'>>
): string {
  const who = instructors.find((i) => i.id === idea.instructorId);
  if (!who) return 'No instructor';
  return who.isContractor
    ? `${firstName(who.name)}, guest`
    : `${firstName(who.name)}, ${hours(idea.durationMinutes)}`;
}

/** What the ticked classes add to staff weeks: "Adds 4.5 h of teaching for Katie". */
export function addedTeaching(
  ideas: ReadonlyArray<Pick<ClassIdea, 'instructorId' | 'durationMinutes'>>,
  instructors: ReadonlyArray<Pick<Instructor, 'id' | 'name' | 'isContractor'>>
): string {
  const minutes = new Map<string, number>();
  for (const idea of ideas) {
    const who = instructors.find((i) => i.id === idea.instructorId);
    if (!who || who.isContractor) continue;
    const name = firstName(who.name);
    minutes.set(name, (minutes.get(name) ?? 0) + idea.durationMinutes);
  }
  if (minutes.size === 0) return 'Adds no teaching hours for staff';
  return `Adds ${[...minutes].map(([name, m]) => `${hours(m)} of teaching for ${name}`).join(' and ')}`;
}

/** The studio's wall-clock date and time as an instant. */
export function sessionInstant(date: string, time: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return zonedWallClockToInstant(y, m, d, h * 60 + min);
}

/** `2027-02` from the address, or next month when it is missing or not a month. */
export function planMonthParam(value: string | null, now: Date): string {
  if (value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return value;
  const [y, m] = zonedDateKey(now).split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
}

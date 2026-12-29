import { describe, expect, it } from 'vitest';
import type { Class } from './class';
import {
  calendarSeatChecks,
  classIdeas,
  classesWantedAgain,
  monthPlanning,
  planningDayChoices,
  slowClasses,
  upcomingMonthCounts,
  waitingDrafts,
} from './class-planning';
import type { ClassMonthPlan } from './class-planning';
import { zonedWallClockToInstant } from './student-lesson-schedule';

/** 6 PM in Morgantown on a date, whatever the test's timezone. */
const evening = (key: string, minutes = 18 * 60): Date => {
  const [y, m, d] = key.split('-').map(Number);
  return zonedWallClockToInstant(y, m, d, minutes);
};
const at9 = (key: string) => evening(key, 9 * 60);
const TODAY = at9('2026-12-29');

function cls(id: string, dates: string[], extra: Partial<Class> = {}): Class {
  return {
    id,
    name: 'Copper Earrings',
    description: 'Invented.',
    sessions: dates.map((d) => ({ dateTime: evening(d) })),
    durationMinutes: 90,
    capacity: 8,
    priceCents: 4500,
    skillLevel: 'beginner',
    status: 'published',
    createdAt: TODAY,
    updatedAt: TODAY,
    ...extra,
  };
}

const month = (prefix: string, count: number): Class[] =>
  Array.from({ length: count }, (_, i) =>
    cls(`${prefix}-${i}`, [`${prefix}-${String(2 + i * 3).padStart(2, '0')}`])
  );
const plan = (extra: Partial<ClassMonthPlan>): ClassMonthPlan => ({
  month: '2027-02',
  updatedAt: TODAY,
  ...extra,
});
const january = month('2027-01', 6);

describe('month counts', () => {
  it('shows this month and next, moving on in the last week', () => {
    const classes = [...january, cls('feb', ['2027-02-18', '2027-02-25', '2027-03-04'])];
    expect(upcomingMonthCounts(classes, TODAY)).toEqual([
      { month: '2027-01', name: 'January', listed: 6 },
      { month: '2027-02', name: 'February', listed: 1 },
    ]);
    expect(upcomingMonthCounts(classes, at9('2027-01-14')).map((m) => m.name)).toEqual([
      'January',
      'February',
    ]);
  });

  it('counts a class in the month it starts, on the studio clock', () => {
    // 8 PM on January 31 is already February in UTC.
    const late = cls('late', [], { sessions: [{ dateTime: evening('2027-01-31', 20 * 60) }] });
    expect(upcomingMonthCounts([late], TODAY).map((m) => m.listed)).toEqual([1, 0]);
  });

  it('leaves out drafts, cancelled classes and private hours', () => {
    const classes = [
      cls('a', ['2027-01-05'], { status: 'draft' }),
      cls('b', ['2027-01-06'], { status: 'cancelled' }),
      cls('c', ['2027-01-07'], { format: 'privateHours' }),
    ];
    expect(upcomingMonthCounts(classes, TODAY)[0].listed).toBe(0);
  });
});

describe('monthPlanning', () => {
  const prompt = (now: string, classes: Class[], plans: ClassMonthPlan[] = []) =>
    monthPlanning(classes, plans, at9(now)).prompt;

  it('asks seven weeks before mid-month', () => {
    expect(prompt('2026-12-27', january)).toBeNull();
    expect(prompt('2026-12-28', january)).toMatchObject({
      name: 'February',
      phase: 'plan',
      listed: 0,
      needed: 6,
      deadline: '2027-01-11',
    });
  });

  it('is late from the deadline day, and names the first date that can still sell', () => {
    const four = [...january, ...month('2027-02', 4)];
    expect(prompt('2027-01-10', four)?.phase).toBe('plan');
    expect(prompt('2027-01-11', four)).toMatchObject({
      phase: 'late',
      needed: 2,
      sellableFrom: '2027-02-01',
    });
    expect(prompt('2027-01-20', four)?.sellableFrom).toBe('2027-02-10');
  });

  it('is quiet with six listed, and once a new date would come too late', () => {
    expect(prompt('2027-01-12', [...january, ...month('2027-02', 6)])).toBeNull();
    const short = [...month('2027-02', 2), ...month('2027-03', 6)];
    expect(prompt('2027-02-07', short)?.name).toBe('February');
    expect(prompt('2027-02-08', short)).toBeNull();
  });

  it('waits for the day someone chose, then asks', () => {
    const chosen = [plan({ quietUntil: '2026-12-30' })];
    expect(monthPlanning(january, chosen, TODAY)).toEqual({
      prompt: null,
      waiting: [{ month: '2027-02', name: 'February', until: '2026-12-30' }],
    });
    expect(prompt('2026-12-30', january, chosen)?.name).toBe('February');
  });

  it('never asks again about a month that is enough, but does about the next', () => {
    const enough = [plan({ settled: true })];
    expect(monthPlanning(january, enough, TODAY)).toEqual({ prompt: null, waiting: [] });
    expect(prompt('2027-01-26', january, enough)?.name).toBe('March');
  });

  it('would have asked about September 2026 (5 classes), not once October had 7', () => {
    const autumn = [...month('2026-08', 7), ...month('2026-09', 5), ...month('2026-10', 7)];
    expect(prompt('2026-08-12', autumn)).toMatchObject({ name: 'September', needed: 1 });
    expect(prompt('2026-09-12', autumn)).toBeNull();
  });
});

describe('planningDayChoices', () => {
  it('offers in two days, next Monday and the deadline', () => {
    expect(planningDayChoices({ deadline: '2027-01-11' }, TODAY)).toEqual([
      '2026-12-31',
      '2027-01-04',
      '2027-01-11',
    ]);
  });

  it('never offers today, the same day twice, or a day past the deadline', () => {
    expect(planningDayChoices({ deadline: '2027-01-11' }, at9('2027-01-10'))).toEqual([
      '2027-01-11',
    ]);
    // A Monday offers the Monday after.
    expect(planningDayChoices({ deadline: '2027-01-11' }, at9('2027-01-04'))).toEqual([
      '2027-01-06',
      '2027-01-11',
    ]);
  });
});

describe('classes that need a push', () => {
  const ids = (list: Class[]) => list.map((c) => c.id);

  it('lists drafts two to five weeks away, never pottery', () => {
    const drafts = ['2027-01-11', '2027-01-12', '2027-02-02', '2027-02-03'].map((d) =>
      cls(d, [d], { status: 'draft' })
    );
    const pottery = cls('wheel', ['2027-01-20'], { status: 'draft', name: 'Try the Wheel' });
    const undated = cls('copy', [], { status: 'draft' });
    expect(ids(waitingDrafts([...drafts, pottery, undated], TODAY))).toEqual([
      '2027-01-12',
      '2027-02-02',
    ]);
  });

  it('judges a class from two weeks out until its last week, at under half full', () => {
    const on = (date: string, sold: number) =>
      slowClasses([cls('c', [date])], new Map([['c', sold]]), TODAY).length;
    expect(on('2027-01-13', 0)).toBe(0);
    expect(on('2027-01-12', 3)).toBe(1);
    expect(on('2027-01-12', 4)).toBe(0);
    expect(on('2027-01-06', 3)).toBe(1);
    expect(on('2027-01-05', 0)).toBe(0);
  });

  it('judges a series earlier, and a two-day workshop like a single class', () => {
    const series = (first: string) =>
      slowClasses([cls('s', [first, '2027-02-20', '2027-02-27'])], new Map(), TODAY).length;
    expect(series('2027-01-25')).toBe(0);
    expect(series('2027-01-24')).toBe(1);
    expect(series('2027-01-12')).toBe(1);
    expect(series('2027-01-11')).toBe(0);
    expect(slowClasses([cls('w', ['2027-01-20', '2027-01-27'])], new Map(), TODAY)).toEqual([]);
  });

  it('wants another date when six wait for a full class and no other date is open', () => {
    const full = cls('full', ['2027-01-20'], { categoryId: 'glass' });
    const other = cls('other', ['2027-01-27'], { categoryId: 'glass' });
    const wanted = (waiting: number, classes: Class[]) =>
      ids(
        classesWantedAgain(classes, new Map([['full', 8]]), new Map([['full', waiting]]), TODAY)
      );
    expect(wanted(5, [full])).toEqual([]);
    expect(wanted(6, [full])).toEqual(['full']);
    expect(wanted(6, [full, other])).toEqual([]);
    // Its seats have to be counted to know that.
    expect(ids(calendarSeatChecks([full, other], new Map([['full', 6]]), TODAY))).toEqual([
      'full',
      'other',
    ]);
    expect(calendarSeatChecks([full, other], new Map(), TODAY)).toEqual([]);
  });
});

describe('classIdeas', () => {
  const past = (id: string, name: string, extra: Partial<Class> = {}) =>
    cls(id, ['2026-11-12'], { name, ...extra });
  const ideas = (classes: Class[], sold: Record<string, number>) =>
    classIdeas(classes, new Map(Object.entries(sold)), '2027-02', TODAY);

  it('suggests one-session classes that filled, best first, from their latest run', () => {
    const classes = [
      cls('mac-1', ['2026-09-10'], { name: 'Macrame' }),
      cls('mac-2', ['2026-11-10'], { name: 'Macrame' }),
      past('cop', 'Copper'),
      past('slow', 'Paper Making'),
    ];
    const found = ideas(classes, { 'mac-1': 8, 'mac-2': 8, cop: 7, slow: 2 });
    expect(found.map((i) => [i.sourceClassId, i.runs, i.sold, i.offered])).toEqual([
      ['mac-2', 2, 16, 16],
      ['cop', 1, 7, 8],
    ]);
  });

  it('leaves out pottery, seasonal classes, series, and what the month already has', () => {
    const classes = [
      past('wheel', 'Wheel and Glaze'),
      past('snow', 'Holiday Ornaments'),
      cls('series', ['2026-10-01', '2026-10-08'], { name: 'Studio Series' }),
      past('cop', 'Copper'),
      cls('feb', ['2027-02-09'], { name: 'Copper', status: 'draft' }),
    ];
    expect(ideas(classes, { wheel: 8, snow: 8, series: 8, cop: 8 })).toEqual([]);
  });

  it('gives each a different open weekday with time to sell, away from other classes', () => {
    const classes = [
      cls('feb', ['2027-02-18'], { name: 'Studio Series' }),
      past('a', 'Copper'),
      past('b', 'Macrame'),
    ];
    const found = ideas(classes, { a: 8, b: 8 });
    expect(found.map((i) => i.date)).toEqual(['2027-02-01', '2027-02-09']);
    const late = classIdeas(
      classes,
      new Map([['a', 8]]),
      '2027-02',
      at9('2027-01-28')
    );
    expect(late[0].date >= '2027-02-18').toBe(true);
  });

  it('keeps an evening start and moves a weekend daytime class to 6 PM', () => {
    const run = (id: string, minutes: number) =>
      past(id, id, { sessions: [{ dateTime: evening('2026-11-14', minutes) }] });
    const found = ideas([run('late', 18 * 60 + 30), run('noon', 12 * 60)], { late: 8, noon: 8 });
    expect(Object.fromEntries(found.map((i) => [i.name, i.time]))).toEqual({
      late: '18:30',
      noon: '18:00',
    });
  });

  it('says how the next listed run is selling', () => {
    const classes = [past('kin', 'Fabric Pictures'), cls('next', ['2027-01-26'], { name: 'Fabric Pictures' })];
    expect(ideas(classes, { kin: 8 })[0].upcoming).toEqual({
      date: '2027-01-26',
      sold: 0,
      capacity: 8,
    });
  });
});

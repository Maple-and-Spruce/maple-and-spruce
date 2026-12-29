import { describe, expect, it } from 'vitest';
import type { Class } from '@maple/ts/domain';
import { buildClassAdvice, hasSlowClass } from './class-advice-view';
import type { ClassAdviceKind, ClassAdviceSources } from './class-advice-view';
import {
  ADVICE_NOW,
  adviceClass,
  adviceClasses,
  adviceFollowUps,
  adviceRegistrations,
  adviceSeats,
  evening,
  fullMonths,
} from './class-advice-fixtures';

const build = (extra: Partial<ClassAdviceSources> = {}) =>
  buildClassAdvice({
    classes: [],
    registrations: [],
    waitlistCounts: {},
    followUps: [],
    now: ADVICE_NOW,
    ...extra,
  });

const line = (kind: ClassAdviceKind, extra: Partial<ClassAdviceSources>) =>
  build(extra).find((l) => l.kind === kind);

/** `count` weekly-ish classes in a month of any year. */
const month = (year: number, m: number, count: number): Class[] =>
  Array.from({ length: count }, (_, i) =>
    adviceClass(`${year}-${m}-${i}`, 'Copper Earrings', [new Date(year, m, 2 + i * 3, 18)]),
  );

describe('today, December 29', () => {
  const lines = build({ classes: adviceClasses, registrations: adviceRegistrations });

  it('says what to do, one line per rule', () => {
    expect(lines.map((l) => [l.title, l.detail])).toEqual([
      [
        'February needs 5 more classes by Mon, Jan 11',
        '1 of 6 listed. Start with the draft: Heart Basket (Sun, Feb 14).',
      ],
      [
        '2 draft classes are waiting to be published',
        'Market Basket (Sat, Jan 16), Scrap Journals (Sun, Jan 17). Publish or move the date.',
      ],
      [
        '2 classes are filling slowly',
        'Paper Party Workshop (Sun, Jan 10) 2/5, Daytime Glass Series (Wed, Jan 20) 2/8. Share or post them.',
      ],
    ]);
  });

  it('never suggests a pottery draft while pottery is on hold', () => {
    expect(JSON.stringify(lines)).not.toContain('Wheel');
  });
});

describe('thin month', () => {
  const at = (now: Date, classes: Class[]) => line('thin-month', { now, classes });

  it('starts seven weeks before mid-month', () => {
    const february = month(2027, 0, 6);
    expect(at(new Date(2026, 11, 27, 9), february)).toBeUndefined();
    expect(at(new Date(2026, 11, 28, 9), february)?.title).toBe(
      'February needs 6 more classes by Mon, Jan 11',
    );
  });

  it('turns urgent after the deadline and names dates that can still fill', () => {
    const late = at(new Date(2027, 0, 12, 9), [...month(2027, 0, 6), ...month(2027, 1, 5)]);
    expect(late).toMatchObject({
      title: 'February needs 1 more class now',
      urgent: true,
      href: '/classes?new=1',
      actionLabel: 'Add a class',
    });
    expect(late?.detail).toContain('Dates from Tue, Feb 2 on still have time to fill.');
  });

  it('is quiet with six listed, and stops when a new date would come too late', () => {
    expect(at(new Date(2027, 0, 12, 9), month(2027, 1, 6))).toBeUndefined();
    const few = [...month(2027, 1, 2), ...month(2027, 2, 6)];
    expect(at(new Date(2027, 1, 7, 9), few)?.title).toContain('February');
    expect(at(new Date(2027, 1, 8, 9), few)).toBeUndefined();
  });

  it('mentions a second thin month on the same line', () => {
    const advice = at(new Date(2027, 0, 25, 9), month(2027, 1, 4));
    expect(advice?.title).toBe('February needs 2 more classes now');
    expect(advice?.detail).toContain('March needs 6 by Mon, Feb 8.');
  });

  it('does not count drafts, cancelled classes, private hours or later sessions of a series', () => {
    const listed = [...month(2027, 0, 6), ...month(2027, 1, 5)];
    const february = (extra: Partial<Class>, dates = [evening(1, 20)]) =>
      at(new Date(2027, 0, 5, 9), [...listed, adviceClass('x', 'X', dates, extra)]);
    expect(february({ status: 'draft' })).toBeDefined();
    expect(february({ status: 'cancelled' })).toBeDefined();
    expect(february({ format: 'privateHours' })).toBeDefined();
    expect(february({}, [evening(0, 30), evening(1, 6)])).toBeDefined();
    expect(february({})).toBeUndefined();
  });

  it('would have flagged September 2026 (5 classes) but not October (7)', () => {
    const autumn = [...month(2026, 7, 7), ...month(2026, 8, 5), ...month(2026, 9, 7)];
    expect(at(new Date(2026, 7, 12, 9), autumn)?.title).toBe(
      'September needs 1 more class now',
    );
    expect(at(new Date(2026, 8, 12, 9), autumn)).toBeUndefined();
  });
});

describe('waiting draft', () => {
  const draftIn = (date: Date, extra: Partial<Class> = {}) =>
    line('waiting-draft', {
      classes: [adviceClass('d', 'Market Basket', [date], { status: 'draft', ...extra })],
    });

  it('covers drafts two to five weeks away', () => {
    expect(draftIn(evening(0, 11))).toBeUndefined();
    expect(draftIn(evening(0, 12))).toMatchObject({
      title: '1 draft class is waiting to be published',
      urgent: true,
    });
    expect(draftIn(evening(1, 2))?.urgent).toBe(false);
    expect(draftIn(evening(1, 3))).toBeUndefined();
  });

  it('skips undated copies and pottery', () => {
    expect(draftIn(evening(0, 20), { sessions: [] })).toBeUndefined();
    expect(draftIn(evening(0, 20), { name: 'Wheel and Glaze' })).toBeUndefined();
  });

  it('names three and counts the rest', () => {
    const classes = [12, 13, 14, 15, 16].map((d) =>
      adviceClass(`d${d}`, `Basket ${d}`, [evening(0, d)], { status: 'draft' }),
    );
    expect(line('waiting-draft', { classes })?.detail).toContain('and 2 more.');
  });
});

describe('slow class', () => {
  const slow = (days: number, seats: number, sessions = 1, extra = {}) => {
    const start = (n: number) => new Date(2026, 11, 29 + days + n * 7, 18);
    return line('slow-class', {
      classes: [
        adviceClass('c', 'Copper Earrings', Array.from({ length: sessions }, (_, i) => start(i))),
      ],
      registrations: seats ? [adviceSeats('c', seats)] : [],
      ...extra,
    });
  };

  it('is under half full, from two weeks out until the last week', () => {
    expect(slow(15, 3)).toBeUndefined();
    expect(slow(14, 3)).toMatchObject({
      title: '1 class is filling slowly',
      href: '/classes/c/roster',
    });
    expect(slow(14, 4)).toBeUndefined();
    expect(slow(8, 0)).toBeDefined();
    expect(slow(7, 0)).toBeUndefined();
  });

  it('judges a series earlier, and a two-day workshop like a single class', () => {
    expect(slow(27, 2, 6)).toBeUndefined();
    expect(slow(26, 2, 6)).toBeDefined();
    expect(slow(14, 2, 6)).toBeDefined();
    expect(slow(13, 2, 6)).toBeUndefined();
    expect(slow(20, 0, 2)).toBeUndefined();
    expect(slow(12, 0, 2)).toBeDefined();
  });

  it('points at the waitlist follow-up when someone waited for this kind of class', () => {
    const args = { classes: adviceClasses, registrations: adviceRegistrations };
    expect(line('slow-class', { ...args, followUps: adviceFollowUps })).toMatchObject({
      href: '/classes/waitlist-follow-up',
      actionLabel: 'Email waitlist',
    });
    expect(line('slow-class', { ...args, followUps: adviceFollowUps })?.detail).toContain(
      '2 people waited for a class like this.',
    );
    expect(line('slow-class', { ...args, followUps: null })?.actionLabel).toBe('Open classes');
  });

  it('knows on its own whether the follow-ups are needed', () => {
    expect(hasSlowClass(adviceClasses, adviceRegistrations, ADVICE_NOW)).toBe(true);
    expect(hasSlowClass([], [], ADVICE_NOW)).toBe(false);
  });
});

describe('demand', () => {
  const glass = { categoryId: 'glass' };
  const demand = (waiting: number | null, other: Class[] = []) =>
    line('demand', {
      classes: [adviceClass('full', 'Glass Snowflakes', [evening(0, 7)], glass), ...other],
      registrations: [adviceSeats('full', 8)],
      waitlistCounts: waiting === null ? null : { full: waiting },
    });

  it('needs a full class with six waiting', () => {
    expect(demand(5)).toBeUndefined();
    expect(demand(null)).toBeUndefined();
    expect(demand(6)?.detail).toBe('Glass Snowflakes (Thu, Jan 7), 6 waiting.');
  });

  it('is met by another open date of the same kind', () => {
    const open = adviceClass('open', 'Glass Stars', [evening(0, 21)], glass);
    expect(demand(9, [open])).toBeUndefined();
    expect(demand(9, [{ ...open, categoryId: 'copper' }])).toBeDefined();
  });
});

it('says nothing when nothing is needed', () => {
  expect(build({ classes: fullMonths([0, 1]), registrations: [4, 9, 12].map((d) => adviceSeats(`m0-${d}`, 6)) })).toEqual([]);
});

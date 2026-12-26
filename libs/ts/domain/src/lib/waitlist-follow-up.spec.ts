import { describe, it, expect } from 'vitest';
import type { ClassWaitlistEntry } from './class-waitlist';
import {
  WAITLIST_FOLLOW_UP_LOOKBACK_DAYS,
  buildWaitlistFollowUps,
  waitlistFollowUpEmail,
  type WaitlistFollowUpSources,
} from './waitlist-follow-up';

/** All people are invented. */
const NOW = new Date('2026-12-21T15:00:00Z');
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY);

type Cls = WaitlistFollowUpSources['classes'][number];
type Reg = WaitlistFollowUpSources['registrations'][number];

const cls = (id: string, days: number, extra: Partial<Cls> = {}): Cls => ({
  id,
  name: `Studio Series ${id}`,
  status: 'published',
  categoryId: 'studio',
  sessions: [{ dateTime: at(days) }],
  capacity: 2,
  priceCents: 12000,
  webflowSlug: `studio-${id}`,
  createdAt: at(-60),
  ...extra,
});

const signup = (
  email: string,
  classId = 'past',
  extra: Partial<ClassWaitlistEntry> = {}
): ClassWaitlistEntry => ({
  id: email.toLowerCase(),
  classId,
  email,
  createdAt: at(-30),
  ...extra,
});

const reg = (id: string, classId: string, email: string, extra: Partial<Reg> = {}): Reg => ({
  id,
  classId,
  customerEmail: email,
  status: 'confirmed',
  quantity: 1,
  createdAt: at(-10),
  ...extra,
});

const build = (overrides: Partial<WaitlistFollowUpSources> = {}) =>
  buildWaitlistFollowUps({
    now: NOW,
    signups: [signup('robin@example.com')],
    classes: [cls('past', -20), cls('jan', 20)],
    categories: [
      { id: 'studio', name: 'Stained Glass Studio Series' },
      { id: 'copper', name: 'Hammered Copper' },
    ],
    registrations: [],
    optedOut: new Set(),
    ...overrides,
  });

const emails = (overrides: Partial<WaitlistFollowUpSources> = {}) =>
  build(overrides).flatMap((f) => f.people.map((p) => p.email));

describe('buildWaitlistFollowUps', () => {
  it('matches a past waitlister with an open class in the same category', () => {
    const [f, ...rest] = build();
    expect(rest).toEqual([]);
    expect(f).toMatchObject({
      categoryId: 'studio',
      people: [
        {
          email: 'robin@example.com',
          waitedFor: 'Studio Series past',
          signups: [{ classId: 'past', id: 'robin@example.com' }],
        },
      ],
    });
    expect(f.people[0].offers).toEqual([
      {
        classId: 'jan',
        name: 'Studio Series jan',
        when: expect.stringMatching(/^Jan.10 · 10:00.AM$/),
        price: '$120',
        url: expect.stringContaining('https://mapleandsprucefolkarts.com/classes/studio-jan?utm_source=waitlist'),
      },
    ]);
  });

  it.each([
    ['is in another category', { categoryId: 'copper' }],
    ['is a draft', { status: 'draft' as const }],
    ['has started', { sessions: [{ dateTime: at(-1) }] }],
    ['has closed registration', { registrationClosesAt: at(-1) }],
    ['has no page on the website yet', { webflowSlug: undefined }],
  ])('offers nothing when the class %s', (_label, extra) => {
    expect(build({ classes: [cls('past', -20), cls('jan', 20, extra)] })).toEqual([]);
  });

  it('counts seats by quantity, and a cancelled booking frees its seats', () => {
    const full = reg('r1', 'jan', 'olive@example.com', { quantity: 2 });
    expect(emails({ registrations: [full] })).toEqual([]);
    expect(emails({ registrations: [{ ...full, status: 'cancelled' }] })).toEqual([
      'robin@example.com',
    ]);
  });

  it('does not count a registration passed in twice', () => {
    const one = reg('r1', 'jan', 'olive@example.com');
    expect(emails({ registrations: [one, one] })).toEqual(['robin@example.com']);
  });

  it('offers private hours while an hour is still free', () => {
    const hours = cls('jan', 20, {
      format: 'privateHours',
      sessions: [{ dateTime: at(20) }, { dateTime: at(21) }],
    });
    const held = (id: string, slotStart: Date) =>
      reg(id, 'jan', 'olive@example.com', { slotStart });
    const one = build({ classes: [cls('past', -20), hours], registrations: [held('r1', at(20))] });
    expect(one[0].openClasses[0]).toMatchObject({
      when: expect.stringMatching(/^Private group hours: Jan.10, Jan.11$/),
      price: '$120 per group',
    });
    expect(
      build({
        classes: [cls('past', -20), hours],
        registrations: [held('r1', at(20)), held('r2', at(21))],
      })
    ).toEqual([]);
  });

  it('gives each signup one follow-up, but a newer signup earns its own', () => {
    const answered = signup('robin@example.com', 'past', { followedUpAt: at(-5) });
    expect(emails({ signups: [answered] })).toEqual([]);
    const classes = [cls('past', -20), cls('past2', -3), cls('jan', 20)];
    const [f] = build({ classes, signups: [answered, signup('robin@example.com', 'past2')] });
    expect(f.people[0].signups).toEqual([{ classId: 'past2', id: 'robin@example.com' }]);
  });

  it('includes someone who was told about a spot and did not book', () => {
    expect(
      emails({ signups: [signup('robin@example.com', 'past', { notifiedAt: at(-25) })] })
    ).toEqual(['robin@example.com']);
  });

  it('leaves out signups older than the lookback', () => {
    const createdAt = at(-WAITLIST_FOLLOW_UP_LOOKBACK_DAYS - 1);
    expect(emails({ signups: [signup('robin@example.com', 'past', { createdAt })] })).toEqual([]);
  });

  it('leaves out anyone who opted out', () => {
    expect(emails({ optedOut: new Set(['robin@example.com']) })).toEqual([]);
  });

  it('leaves out anyone who booked in the category since signing up', () => {
    const since = reg('r1', 'past', 'ROBIN@example.com', { createdAt: at(-29) });
    expect(emails({ registrations: [since] })).toEqual([]);
    // Before signing up, or cancelled: still looking.
    expect(emails({ registrations: [{ ...since, createdAt: at(-90) }] })).toHaveLength(1);
    expect(emails({ registrations: [{ ...since, status: 'cancelled' }] })).toHaveLength(1);
  });

  it('leaves out anyone already in an open class, however long ago they booked', () => {
    expect(
      emails({ registrations: [reg('r1', 'jan', 'robin@example.com', { createdAt: at(-90) })] })
    ).toEqual([]);
  });

  it('never offers back a class they waitlisted for', () => {
    const signups = [signup('robin@example.com', 'jan')];
    expect(build({ signups })).toEqual([]);
    const [f] = build({ signups, classes: [cls('jan', 20), cls('feb', 50)] });
    expect(f.people[0].offers.map((o) => o.classId)).toEqual(['feb']);
  });

  it('is one email per address, naming the latest class and answering every signup', () => {
    const [f] = build({
      classes: [cls('old', -90), cls('past', -20), cls('jan', 20)],
      signups: [
        signup('Robin@Example.com', 'old', { createdAt: at(-100) }),
        signup('robin@example.com', 'past'),
      ],
    });
    expect(f.people).toHaveLength(1);
    expect(f.people[0].waitedFor).toBe('Studio Series past');
    expect(f.people[0].signups).toHaveLength(2);
  });

  it('lists at most three classes, soonest first', () => {
    const [f] = build({
      classes: [cls('past', -20), cls('d', 40), cls('a', 10), cls('c', 30), cls('b', 20)],
    });
    expect(f.people[0].offers.map((o) => o.classId)).toEqual(['a', 'b', 'c']);
    expect(f.openClasses).toHaveLength(4);
  });
});

describe('waitlistFollowUpEmail', () => {
  it('reads naturally for one class and for several, with no em dash', () => {
    const [f] = build({ classes: [cls('past', -20), cls('jan', 20), cls('feb', 50)] });
    const several = waitlistFollowUpEmail(f.categoryName, f.people[0]);
    const one = waitlistFollowUpEmail(f.categoryName, {
      ...f.people[0],
      offers: f.people[0].offers.slice(0, 1),
    });
    expect(several.subject).toBe('Open spots: Stained Glass Studio Series');
    expect(several.intro).toBe(
      'You joined the waitlist for Studio Series past. These upcoming classes are similar and have open spots:'
    );
    expect(one.intro).toContain('This upcoming class is similar and has open spots:');
    expect(JSON.stringify([one, several])).not.toContain('\u2014');
  });
});

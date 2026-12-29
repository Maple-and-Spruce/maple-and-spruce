import { describe, it, expect } from 'vitest';
import {
  groupInboxItems,
  inboxAgeText,
  inboxAgo,
  inboxDoneLabel,
  inboxDoneText,
  inboxGroupAction,
  inboxGroupDetail,
  inboxGroupTitle,
  inboxKindLabel,
  inboxSummarySuffix,
  inboxTone,
  inboxUntil,
} from './inbox-view';
import { FIXTURE_NOW, fixtureInboxItems } from './dashboard-fixtures';

const NOW = FIXTURE_NOW;
const minus = (ms: number) => new Date(NOW.getTime() - ms);
const plus = (ms: number) => new Date(NOW.getTime() + ms);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe('inboxAgo', () => {
  it.each([
    [10_000, 'Just now'],
    [MIN, '1 minute ago'],
    [12 * MIN, '12 minutes ago'],
    [HOUR, '1 hour ago'],
    [2 * HOUR, '2 hours ago'],
    [30 * HOUR, 'Yesterday'],
    [3 * DAY, '3 days ago'],
    [20 * DAY, '2 weeks ago'],
  ])('%i ms ago reads "%s"', (ms, text) => {
    expect(inboxAgo(minus(ms), NOW)).toBe(text);
  });
});

describe('inboxUntil', () => {
  it.each([
    [-MIN, 'Class now'],
    [20 * MIN, 'Class in 20 minutes'],
    [HOUR, 'Class in 1 hour'],
    [8 * HOUR, 'Class in 8 hours'],
    [30 * HOUR, 'Class tomorrow'],
    [3 * DAY, 'Class in 3 days'],
  ])('%i ms ahead reads "%s"', (ms, text) => {
    expect(inboxUntil(plus(ms), NOW)).toBe(text);
  });
});

describe('row text', () => {
  it('uses the deadline when there is one, else the age', () => {
    const [charge, agreement] = fixtureInboxItems;
    expect(inboxAgeText(charge, NOW)).toBe('Yesterday');
    expect(inboxAgeText(agreement, NOW)).toBe('Class in 3 hours');
  });

  it('labels kinds and names the check button for a screen reader', () => {
    expect(inboxKindLabel('agreement-unsigned')).toBe('Unsigned');
    expect(inboxDoneLabel(fixtureInboxItems[0])).toBe(
      'Mark done: Charge failed, Iris Calloway · $35'
    );
  });

  it('colours by family', () => {
    expect(inboxTone('lesson-inquiry')).toBe('inquiry');
    expect(inboxTone('lesson-inquiries-older')).toBe('inquiry');
    expect(inboxTone('charge-failed')).toBe('failure');
    expect(inboxTone('invoice-sync-failed')).toBe('failure');
    expect(inboxTone('craft-club-past-due')).toBe('failure');
    expect(inboxTone('agreement-unsigned')).toBe('deadline');
    expect(inboxTone('class-under-minimum')).toBe('deadline');
    expect(inboxTone('craft-club-requested')).toBe('quiet');
    expect(inboxTone('sync-conflicts')).toBe('quiet');
  });
});

describe('grouping', () => {
  const groups = groupInboxItems(fixtureInboxItems);
  const [charges, agreements, inquiries] = groups;

  it('makes one group per kind, most urgent kind first', () => {
    expect(groups.map((g) => [g.kind, g.items.length])).toEqual([
      ['charge-failed', 1],
      ['agreement-unsigned', 1],
      ['lesson-inquiry', 2],
      ['craft-club-requested', 1],
      ['lesson-unbilled', 1],
      ['sync-conflicts', 1],
    ]);
  });

  it('counts the group and says how long the oldest has waited', () => {
    expect(inboxGroupTitle(inquiries)).toBe('2 new inquiries');
    expect(inboxGroupDetail(inquiries, NOW)).toBe('Oldest: 4 days ago');
  });

  it('counts down to the nearest deadline when there is one', () => {
    const later = { ...agreements.items[0], dueAt: plus(5 * DAY).toISOString() };
    const group = { ...agreements, items: [later, ...agreements.items] };
    expect(inboxGroupDetail(group, NOW)).toBe('Next: class in 3 hours');
  });

  it('links to the page that handles them all, else to the inbox page', () => {
    expect(inboxGroupAction(inquiries)).toEqual({ href: '/leads', label: 'Reply' });
    const [charge] = charges.items;
    const two = { ...charges, items: [charge, { ...charge, href: '/students/stu-other' }] };
    expect(inboxGroupAction(two)).toEqual({ href: '/inbox', label: 'See all' });
  });
});

describe('done and counts', () => {
  it('says how an item left', () => {
    const item = fixtureInboxItems[0];
    expect(
      inboxDoneText({ item, reason: 'marked-done', at: minus(30 * HOUR).toISOString() }, NOW)
    ).toBe('Marked done yesterday');
    expect(
      inboxDoneText({ item, reason: 'cleared', at: minus(3 * DAY).toISOString() }, NOW)
    ).toBe('Cleared itself after 45 days, 3 days ago');
  });

  it('adds the inbox to the header line only when there is something in it', () => {
    expect(inboxSummarySuffix(7)).toBe(' · 7 in the inbox');
    expect(inboxSummarySuffix(0)).toBe('');
  });
});

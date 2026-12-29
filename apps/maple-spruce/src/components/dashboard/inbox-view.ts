/**
 * Pure view helpers for the Home dashboard's Inbox card (#235).
 *
 * The server decides what is in the inbox and in what order
 * (`buildInboxItems`); this only turns an item into the words and colours of
 * its row. Everything takes `now`, so stories and tests read the same.
 */
import { INBOX_AUTO_CLEAR_DAYS, INBOX_KIND_LABELS } from '@maple/ts/domain';
import type { InboxDoneItem, InboxItem, InboxItemKind } from '@maple/ts/domain';

/** Every item on one page. */
export const INBOX_PATH = '/inbox';
/** Rows (one per kind) the card shows; the rest are on the inbox page. */
export const INBOX_ROW_CAP = 4;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
// oxlint-disable-next-line maple/no-day-as-24-hours -- elapsed time ("3 days ago"), not calendar days
const DAY_MS = 24 * HOUR_MS;

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** How long ago: "Just now", "12 minutes ago", "2 hours ago", "Yesterday", "3 days ago". */
export function inboxAgo(occurredAt: Date, now: Date): string {
  const diff = now.getTime() - occurredAt.getTime();
  if (diff < MINUTE_MS) return 'Just now';
  if (diff < HOUR_MS) return `${plural(Math.floor(diff / MINUTE_MS), 'minute')} ago`;
  if (diff < DAY_MS) return `${plural(Math.floor(diff / HOUR_MS), 'hour')} ago`;
  if (diff < 2 * DAY_MS) return 'Yesterday';
  if (diff < 14 * DAY_MS) return `${Math.floor(diff / DAY_MS)} days ago`;
  return `${Math.floor(diff / (7 * DAY_MS))} weeks ago`;
}

/** Until a deadline: "Class in 8 hours", "Class tomorrow", "Class in 3 days". */
export function inboxUntil(dueAt: Date, now: Date): string {
  const diff = dueAt.getTime() - now.getTime();
  if (diff <= 0) return 'Class now';
  if (diff < HOUR_MS) return `Class in ${plural(Math.ceil(diff / MINUTE_MS), 'minute')}`;
  if (diff < DAY_MS) return `Class in ${plural(Math.round(diff / HOUR_MS), 'hour')}`;
  if (diff < 2 * DAY_MS) return 'Class tomorrow';
  return `Class in ${Math.round(diff / DAY_MS)} days`;
}

/** The age half of a row's eyebrow: time until a deadline, else time since. */
export function inboxAgeText(
  item: Pick<InboxItem, 'occurredAt' | 'dueAt'>,
  now: Date
): string {
  return item.dueAt
    ? inboxUntil(new Date(item.dueAt), now)
    : inboxAgo(new Date(item.occurredAt), now);
}

/** Which family of colour a row takes. */
export type InboxTone = 'inquiry' | 'failure' | 'deadline' | 'quiet';

export function inboxTone(kind: InboxItemKind): InboxTone {
  switch (kind) {
    case 'lesson-inquiry':
    case 'lesson-inquiries-older':
    case 'waitlist-follow-up':
    case 'class-wanted':
      return 'inquiry';
    case 'charge-failed':
    case 'invoice-sync-failed':
    case 'craft-club-past-due':
      return 'failure';
    case 'agreement-unsigned':
    case 'instructor-not-ready':
    case 'class-under-minimum':
    case 'class-draft':
    case 'class-slow':
      return 'deadline';
    default:
      return 'quiet';
  }
}

export function inboxKindLabel(kind: InboxItemKind): string {
  return INBOX_KIND_LABELS[kind] ?? kind;
}

/** The check button's accessible name: "Mark done: Charge failed, Robin · $35". */
export function inboxDoneLabel(item: Pick<InboxItem, 'kind' | 'title'>): string {
  return `Mark done: ${inboxKindLabel(item.kind)}, ${item.title}`;
}

/** A group's heading after its count: "5 Hope claims to submit". */
const GROUP_NAMES: Record<InboxItemKind, string> = {
  'lesson-inquiry': 'new inquiries',
  'lesson-inquiries-older': 'older inquiries',
  'charge-failed': 'failed charges',
  'craft-club-past-due': 'failed Craft Club payments',
  'craft-club-requested': 'Craft Club requests',
  'agreement-unsigned': 'classes with unsigned agreements',
  'sync-conflicts': 'sync conflicts',
  'staff-hours': 'shifts to approve',
  'refund-partial': 'part refunds to check',
  'refund-review': 'refunds to check',
  'cancellation-request': 'cancellations to finish',
  'instructor-not-ready': 'instructors not cleared',
  'class-under-minimum': 'classes under their minimum',
  'registration-note': 'customer notes',
  'waitlist-follow-up': 'waitlists to email',
  'instructor-payout': 'instructors to pay',
  'class-draft': 'classes to publish',
  'class-slow': 'classes filling slowly',
  'class-wanted': 'full classes with a waitlist',
  'lesson-unbilled': 'lessons to bill',
  'invoice-overdue': 'overdue invoices',
  'invoice-sync-failed': 'invoices to check in Square',
  'hope-unsubmitted': 'Hope claims to submit',
  'lesson-unattributed': 'lessons in no block',
};

export interface InboxGroup {
  kind: InboxItemKind;
  items: InboxItem[];
}

/** One group per kind, in the order each kind first comes up: most urgent first. */
export function groupInboxItems(items: ReadonlyArray<InboxItem>): InboxGroup[] {
  const groups = new Map<InboxItemKind, InboxItem[]>();
  for (const item of items) {
    groups.set(item.kind, [...(groups.get(item.kind) ?? []), item]);
  }
  return [...groups].map(([kind, grouped]) => ({ kind, items: grouped }));
}

/** "5 Hope claims to submit" */
export function inboxGroupTitle(group: InboxGroup): string {
  return `${group.items.length} ${GROUP_NAMES[group.kind] ?? inboxKindLabel(group.kind)}`;
}

/** The nearest deadline ("Next: class tomorrow"), else the longest wait ("Oldest: 12 days ago"). */
export function inboxGroupDetail(group: InboxGroup, now: Date): string {
  const due = group.items.filter((i) => i.dueAt);
  const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);
  if (due.length > 0) {
    const next = due.reduce((a, b) => ((a.dueAt ?? '') <= (b.dueAt ?? '') ? a : b));
    return `Next: ${lower(inboxAgeText(next, now))}`;
  }
  const oldest = group.items.reduce((a, b) => (a.occurredAt <= b.occurredAt ? a : b));
  return `Oldest: ${lower(inboxAgeText(oldest, now))}`;
}

/** Straight to where the whole group is handled, if that is one page; else the inbox page. */
export function inboxGroupAction(group: InboxGroup): { href: string; label: string } {
  const [first, ...rest] = group.items;
  return rest.every((i) => i.href === first.href)
    ? { href: first.href, label: first.actionLabel }
    : { href: INBOX_PATH, label: 'See all' };
}

/** Why and when an item is on the Done list: "Marked done yesterday". */
export function inboxDoneText(done: InboxDoneItem, now: Date): string {
  const ago = inboxAgo(new Date(done.at), now);
  const when = ago.charAt(0).toLowerCase() + ago.slice(1);
  return done.reason === 'cleared'
    ? `Cleared itself after ${INBOX_AUTO_CLEAR_DAYS} days, ${when}`
    : `Marked done ${when}`;
}

/** Appended to the page header's one-liner: " · 3 in the inbox". */
export function inboxSummarySuffix(count: number): string {
  return count > 0 ? ` · ${count} in the inbox` : '';
}

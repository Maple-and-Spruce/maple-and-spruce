import { describe, it, expect } from 'vitest';
import {
  INBOX_INSTRUCTOR_READINESS_WINDOW_DAYS,
  INBOX_KIND_LABELS,
  INBOX_NOTE_EXCERPT_LENGTH,
  INBOX_NOTE_LOOKBACK_DAYS,
  INBOX_REFUND_LOOKBACK_DAYS,
  INBOX_UNDER_MINIMUM_WINDOW_DAYS,
  buildInboxItems,
  classesForMinimumCheck,
  inboxKindOfKey,
  inboxRank,
  isWellFormedInboxKey,
  nextSessionAt,
  noteExcerpt,
  sortInboxItems,
  sortOutInbox,
} from './inbox';
import type { InboxDismissal, InboxItem, InboxMinimumClass, InboxSources } from './inbox';
import type { Class } from './class';
import type { NeedsAttentionGroup } from './needs-attention';

/** Wednesday Oct 14 2026, 3:10 PM in New York. All people are invented. */
const NOW = new Date('2026-10-14T19:10:00Z');
const HOUR = 3_600_000;
const DAY = 86_400_000;
const ago = (msAgo: number) => new Date(NOW.getTime() - msAgo);
const ahead = (msAhead: number) => new Date(NOW.getTime() + msAhead);

/** What is left once these keys are marked done. */
const withoutDismissed = (items: InboxItem[], done: ReadonlySet<string>) =>
  sortOutInbox(
    items,
    [...done].map((key) => ({ key, kind: 'lesson-inquiry', dismissedAt: NOW })),
    NOW
  ).items;

function sources(overrides: Partial<InboxSources> = {}): InboxSources {
  return {
    now: NOW,
    inquiries: [],
    charges: [],
    studentNames: new Map(),
    nextLessonAt: new Map(),
    craftClubMembers: [],
    agreementRequests: [],
    classes: [],
    needsAttention: [],
    syncConflicts: [],
    openWorkShifts: [],
    refundedRegistrations: [],
    refundReviews: [],
    cancellationRequests: [],
    instructorsNotReady: [],
    minimumClasses: [],
    confirmedSeats: new Map(),
    notedRegistrations: [],
    notedMusicTogetherRegistrations: [],
    sectionNames: new Map(),
    waitlistFollowUps: [],
    instructorPayoutsDue: [],
    calendarClasses: [],
    heldSeats: new Map(),
    waitlistCounts: new Map(),
    timeZone: 'America/New_York',
    ...overrides,
  };
}

const inquiry = (
  id: string,
  submittedAt: Date,
  status: 'new' | 'contacted' | 'lost' = 'new'
) => ({
  id,
  status,
  submittedAt,
  contactName: `Contact ${id}`,
  interest: 'Suzuki violin',
  studentAge: 6,
  formName: 'Suzuki form',
});

const charge = (
  id: string,
  status: 'failed' | 'paid' | 'scheduled' | 'waived',
  resolvedAt?: Date
) => ({
  id,
  status,
  studentId: 'stu-1',
  amountCents: 3500,
  lastError: 'Card declined',
  resolvedAt,
  updatedAt: resolvedAt ?? ago(DAY),
});

const member = (
  id: string,
  status: 'requested' | 'past_due' | 'active' | 'cancelled'
) => ({
  id,
  status,
  name: `Member ${id}`,
  email: `${id}@example.com`,
  createdAt: ago(2 * DAY),
  updatedAt: ago(DAY),
});

const request = (
  id: string,
  classId: string | undefined,
  status: 'pending' | 'signed' = 'pending',
  createdAt = ago(3 * DAY)
) => ({ id, status, classId, createdAt });

function group(
  kind: NeedsAttentionGroup['kind'],
  rows: Array<{ id: string; occurredAt?: Date }>
): NeedsAttentionGroup {
  return {
    kind,
    title: kind,
    because: '',
    rows: rows.map((r) => ({
      kind,
      id: r.id,
      label: 'Test Student',
      detail: 'detail',
      href: `/students/stu-1`,
      resolution: 'navigate',
      occurredAt: r.occurredAt?.toISOString(),
    })),
  };
}

const keys = (items: InboxItem[]) => items.map((i) => i.key);

describe('lesson inquiries', () => {
  it('lists only new inquiries, as a Reply to the leads page', () => {
    const items = buildInboxItems(
      sources({
        inquiries: [
          inquiry('a', ago(2 * HOUR)),
          inquiry('b', ago(HOUR), 'contacted'),
          inquiry('c', ago(HOUR), 'lost'),
        ],
      })
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      key: 'lesson-inquiry:a',
      kind: 'lesson-inquiry',
      title: 'Contact a',
      detail: 'Suzuki violin · age 6 · Suzuki form',
      href: '/leads',
      actionLabel: 'Reply',
      occurredAt: ago(2 * HOUR).toISOString(),
      urgent: false,
    });
  });

  it('flags one waiting three days as stale (urgent)', () => {
    const [item] = buildInboxItems(
      sources({ inquiries: [inquiry('a', ago(3 * DAY))] })
    );
    expect(item.urgent).toBe(true);
  });

  it('leaves out detail parts the form did not ask', () => {
    const [item] = buildInboxItems(
      sources({
        inquiries: [
          { ...inquiry('a', ago(HOUR)), interest: undefined, studentAge: undefined },
        ],
      })
    );
    expect(item.detail).toBe('Suzuki form');
  });

  it('folds new inquiries older than 30 days into one summary row', () => {
    const items = buildInboxItems(
      sources({
        inquiries: [
          inquiry('recent', ago(29 * DAY)),
          inquiry('old1', ago(31 * DAY)),
          inquiry('old2', ago(45 * DAY)),
          inquiry('old-contacted', ago(60 * DAY), 'contacted'),
        ],
      })
    );
    expect(keys(items)).toContain('lesson-inquiry:recent');
    expect(keys(items)).not.toContain('lesson-inquiry:old1');
    const summary = items.find((i) => i.kind === 'lesson-inquiries-older');
    expect(summary).toMatchObject({
      key: 'lesson-inquiries-older:2:old1',
      title: '2 older inquiries never contacted',
      detail: 'Oldest from Sun, Aug 30',
      href: '/leads',
      actionLabel: 'Review',
      urgent: false,
    });
  });

  it('says "inquiry" for a single older one', () => {
    const items = buildInboxItems(
      sources({ inquiries: [inquiry('old', ago(40 * DAY))] })
    );
    expect(items[0].title).toBe('1 older inquiry never contacted');
  });
});

describe('failed lesson charges', () => {
  it('lists only failed charges, keyed on when they failed', () => {
    const failedAt = ago(5 * HOUR);
    const items = buildInboxItems(
      sources({
        charges: [
          charge('chg-1', 'failed', failedAt),
          charge('chg-2', 'paid', ago(HOUR)),
          charge('chg-3', 'scheduled'),
          charge('chg-4', 'waived', ago(HOUR)),
        ],
        studentNames: new Map([['stu-1', 'Robin Ashfield']]),
      })
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      key: `charge-failed:chg-1:${failedAt.getTime()}`,
      kind: 'charge-failed',
      title: 'Robin Ashfield · $35',
      detail: 'Card declined',
      href: '/students/stu-1',
      actionLabel: 'Retry charge',
      urgent: true,
    });
  });

  it('names the next lesson: today with its time, else its date', () => {
    const today = buildInboxItems(
      sources({
        charges: [charge('chg-1', 'failed', ago(HOUR))],
        nextLessonAt: new Map([['stu-1', new Date('2026-10-14T19:30:00Z')]]),
      })
    );
    expect(today[0].detail).toBe('Card declined · lesson today at 3:30 PM');

    const later = buildInboxItems(
      sources({
        charges: [charge('chg-1', 'failed', ago(HOUR))],
        nextLessonAt: new Map([['stu-1', new Date('2026-10-20T19:30:00Z')]]),
      })
    );
    expect(later[0].detail).toBe('Card declined · next lesson Tue, Oct 20');
  });

  it('falls back to "Unknown student", cents and a clipped error', () => {
    const [item] = buildInboxItems(
      sources({
        charges: [
          {
            ...charge('chg-1', 'failed', ago(HOUR)),
            amountCents: 3550,
            lastError: `${'x'.repeat(80)}\nstack`,
          },
        ],
      })
    );
    expect(item.title).toBe('Unknown student · $35.50');
    expect(item.detail).toHaveLength(58);
    expect(item.detail?.endsWith('…')).toBe(true);
  });

  it('resurfaces a dismissed charge that fails again', () => {
    const first = buildInboxItems(
      sources({ charges: [charge('chg-1', 'failed', ago(2 * DAY))] })
    );
    const dismissed = new Set(keys(first));
    expect(withoutDismissed(first, dismissed)).toEqual([]);

    // Retried, failed again: a new failure time, so a new key.
    const again = buildInboxItems(
      sources({ charges: [charge('chg-1', 'failed', ago(HOUR))] })
    );
    expect(withoutDismissed(again, dismissed)).toHaveLength(1);
  });

  it('uses updatedAt when a failure has no resolvedAt', () => {
    const [item] = buildInboxItems(
      sources({ charges: [{ ...charge('chg-1', 'failed'), resolvedAt: undefined }] })
    );
    expect(item.key).toBe(`charge-failed:chg-1:${ago(DAY).getTime()}`);
  });
});

describe('Craft Club', () => {
  it('lists past-due and requested members, nobody else', () => {
    const items = buildInboxItems(
      sources({
        craftClubMembers: [
          member('m1', 'past_due'),
          member('m2', 'requested'),
          member('m3', 'active'),
          member('m4', 'cancelled'),
        ],
      })
    );
    const byKind = Object.fromEntries(items.map((i) => [i.kind, i]));
    expect(Object.keys(byKind).sort()).toEqual([
      'craft-club-past-due',
      'craft-club-requested',
    ]);
    expect(byKind['craft-club-past-due']).toMatchObject({
      key: `craft-club-past-due:m1:${ago(DAY).getTime()}`,
      title: 'Member m1',
      detail: 'Craft Club payment failed',
      href: '/craft-club',
      actionLabel: 'Review',
    });
    expect(byKind['craft-club-requested']).toMatchObject({
      key: 'craft-club-requested:m2',
      detail: 'Wants to join Craft Club',
      occurredAt: ago(2 * DAY).toISOString(),
    });
  });

  it('falls back to the email when a member has no name', () => {
    const [item] = buildInboxItems(
      sources({ craftClubMembers: [{ ...member('m1', 'requested'), name: ' ' }] })
    );
    expect(item.title).toBe('m1@example.com');
  });
});

describe('unsigned agreements', () => {
  const tonight = new Date('2026-10-14T22:00:00Z'); // 6:00 PM local
  const classes = [
    { id: 'cls-tonight', name: 'Stained Glass', sessions: [{ dateTime: tonight }] },
    {
      id: 'cls-sat',
      name: 'Wheel Throwing',
      // A past session is ignored; the next is Saturday.
      sessions: [
        { dateTime: ago(7 * DAY) },
        { dateTime: new Date('2026-10-17T17:00:00Z') },
      ],
    },
    { id: 'cls-far', name: 'Far Off', sessions: [{ dateTime: ahead(8 * DAY) }] },
    { id: 'cls-past', name: 'Done', sessions: [{ dateTime: ago(DAY) }] },
  ];

  it('groups pending requests per class meeting within 7 days', () => {
    const items = buildInboxItems(
      sources({
        classes,
        agreementRequests: [
          request('r1', 'cls-tonight'),
          request('r2', 'cls-tonight', 'pending', ago(DAY)),
          request('r3', 'cls-tonight', 'signed'),
          request('r4', 'cls-sat'),
          request('r5', 'cls-far'),
          request('r6', 'cls-past'),
          request('r7', undefined),
          request('r8', 'cls-missing'),
        ],
      })
    );
    expect(items.map((i) => i.title)).toEqual([
      '2 for tonight’s Stained Glass',
      '1 for Saturday’s Wheel Throwing',
    ]);
    expect(items[0]).toMatchObject({
      key: `agreement-unsigned:cls-tonight:${tonight.getTime()}:${ago(DAY).getTime()}`,
      detail: 'Wed, Oct 14 · 6:00 PM',
      href: '/agreements',
      actionLabel: 'Send reminder',
      dueAt: tonight.toISOString(),
      urgent: true,
    });
    // Saturday is more than 48 hours off.
    expect(items[1].urgent).toBe(false);
  });

  it('says today’s for a daytime class and tomorrow’s for tomorrow', () => {
    const items = buildInboxItems(
      sources({
        classes: [
          { id: 'a', name: 'Morning', sessions: [{ dateTime: new Date('2026-10-14T20:00:00Z') }] },
          { id: 'b', name: 'Next', sessions: [{ dateTime: new Date('2026-10-15T22:00:00Z') }] },
        ],
        agreementRequests: [request('r1', 'a'), request('r2', 'b')],
      })
    );
    expect(items.map((i) => i.title)).toEqual([
      '1 for today’s Morning',
      '1 for tomorrow’s Next',
    ]);
  });

  it('keeps a dismissal when someone signs, resurfaces on a new request', () => {
    const base = sources({
      classes,
      agreementRequests: [
        request('r1', 'cls-tonight', 'pending', ago(3 * DAY)),
        request('r2', 'cls-tonight', 'pending', ago(2 * DAY)),
      ],
    });
    const dismissed = new Set(keys(buildInboxItems(base)));

    const oneSigned = buildInboxItems({
      ...base,
      agreementRequests: [
        request('r1', 'cls-tonight', 'signed', ago(3 * DAY)),
        request('r2', 'cls-tonight', 'pending', ago(2 * DAY)),
      ],
    });
    expect(withoutDismissed(oneSigned, dismissed)).toEqual([]);

    const newOne = buildInboxItems({
      ...base,
      agreementRequests: [
        ...base.agreementRequests,
        request('r3', 'cls-tonight', 'pending', ago(HOUR)),
      ],
    });
    expect(withoutDismissed(newOne, dismissed)).toHaveLength(1);
  });

  it('nextSessionAt picks the earliest session not yet started', () => {
    expect(nextSessionAt(classes[1], NOW)).toEqual(new Date('2026-10-17T17:00:00Z'));
    expect(nextSessionAt(classes[3], NOW)).toBeUndefined();
  });
});

describe('needs-attention rows', () => {
  it('maps each kind to an action, keeping the row link', () => {
    const items = buildInboxItems(
      sources({
        needsAttention: [
          group('lesson-unbilled', [{ id: 'les-1', occurredAt: ago(3 * DAY) }]),
          group('invoice-overdue', [{ id: 'inv-1', occurredAt: ago(20 * DAY) }]),
          group('invoice-sync-failed', [{ id: 'inv-2', occurredAt: ago(DAY) }]),
          group('hope-unsubmitted', [{ id: 'les-2', occurredAt: ago(40 * DAY) }]),
          group('lesson-unattributed', [{ id: 'les-3', occurredAt: ago(DAY) }]),
        ],
      })
    );
    const byKind = Object.fromEntries(items.map((i) => [i.kind, i]));
    expect(byKind['lesson-unbilled']).toMatchObject({
      key: `lesson-unbilled:les-1:${ago(3 * DAY).getTime()}`,
      actionLabel: 'Bill',
      href: '/students/stu-1',
      title: 'Test Student',
      detail: 'detail',
    });
    expect(byKind['invoice-overdue'].actionLabel).toBe('Review');
    expect(byKind['invoice-sync-failed']).toMatchObject({
      actionLabel: 'Review',
      urgent: true,
    });
    // Hope claims are not lesson-window limited: the state still owes them.
    expect(byKind['hope-unsubmitted'].actionLabel).toBe('Submit');
    expect(byKind['lesson-unattributed'].actionLabel).toBe('Review');
  });

  it('lists a lesson to claim that is also in no block once', () => {
    const items = buildInboxItems(
      sources({
        needsAttention: [
          group('hope-unsubmitted', [{ id: 'les-1', occurredAt: ago(3 * DAY) }]),
          group('lesson-unattributed', [
            { id: 'les-1', occurredAt: ago(3 * DAY) },
            { id: 'les-2', occurredAt: ago(DAY) },
          ]),
        ],
      })
    );
    expect(items.map((i) => [i.kind, i.detail])).toEqual([
      ['hope-unsubmitted', 'detail · in no block'],
      ['lesson-unattributed', 'detail'],
    ]);
  });

  it('only chases unbilled and blockless lessons from the last 14 days', () => {
    const items = buildInboxItems(
      sources({
        needsAttention: [
          group('lesson-unbilled', [
            { id: 'recent', occurredAt: ago(13 * DAY) },
            { id: 'old', occurredAt: ago(15 * DAY) },
            { id: 'undated' },
          ]),
          group('lesson-unattributed', [
            { id: 'soon', occurredAt: ahead(3 * DAY) },
            { id: 'stale', occurredAt: ago(30 * DAY) },
          ]),
        ],
      })
    );
    expect(keys(items).map((k) => k.split(':')[1]).sort()).toEqual([
      'recent',
      'soon',
    ]);
  });

  it('ages an undated row from now and keys it on the record alone', () => {
    const items = buildInboxItems(
      sources({ needsAttention: [group('invoice-overdue', [{ id: 'inv-1' }])] })
    );
    expect(items[0]).toMatchObject({
      key: 'invoice-overdue:inv-1',
      occurredAt: NOW.toISOString(),
    });
  });
});

describe('sync conflicts', () => {
  it('is one row for all pending conflicts, absent when there are none', () => {
    expect(buildInboxItems(sources())).toEqual([]);
    const items = buildInboxItems(
      sources({
        syncConflicts: [{ detectedAt: ago(2 * DAY) }, { detectedAt: ago(HOUR) }],
      })
    );
    expect(items).toEqual([
      expect.objectContaining({
        key: `sync-conflicts:2:${ago(HOUR).getTime()}`,
        title: '2 inventory sync conflicts',
        href: '/sync-conflicts',
        actionLabel: 'Review',
      }),
    ]);
    const one = buildInboxItems(sources({ syncConflicts: [{ detectedAt: ago(HOUR) }] }));
    expect(one[0].title).toBe('1 inventory sync conflict');
  });
});

describe('partial refunds (#144)', () => {
  type Refunded = InboxSources['refundedRegistrations'][number];
  const refunded = (overrides: Partial<Refunded> = {}): Refunded => ({
    id: 'reg-1',
    classId: 'cls-1',
    customerName: 'Olive Thompson',
    status: 'confirmed',
    pricePaidCents: 6360,
    refundedAmountCents: 2000,
    lastRefundAt: ago(3 * HOUR),
    updatedAt: ago(3 * HOUR),
    ...overrides,
  });
  const pottery = { id: 'cls-1', name: 'Wheel Pottery', sessions: [] };

  it('lists an enrolled registration refunded in part, linking to its roster', () => {
    const items = buildInboxItems(
      sources({ refundedRegistrations: [refunded()], classes: [pottery] })
    );
    expect(items).toEqual([
      {
        key: 'refund-partial:reg-1:2000',
        kind: 'refund-partial',
        title: 'Wheel Pottery',
        detail: '$20.00 of $63.60 refunded in Square · Olive Thompson',
        href: '/classes/cls-1/roster',
        actionLabel: 'Review',
        occurredAt: ago(3 * HOUR).toISOString(),
        urgent: false,
      },
    ]);
    expect(INBOX_KIND_LABELS['refund-partial']).toBe('Part refund');
  });

  it('a further refund is a new key, so a dismissed row comes back', () => {
    const [first] = buildInboxItems(sources({ refundedRegistrations: [refunded()] }));
    const [second] = buildInboxItems(
      sources({ refundedRegistrations: [refunded({ refundedAmountCents: 3000 })] })
    );
    expect(first.key).not.toBe(second.key);
    expect(second.key).toBe('refund-partial:reg-1:3000');
  });

  it('leaves out full refunds, cancellations and registrations with nothing refunded', () => {
    const items = buildInboxItems(
      sources({
        refundedRegistrations: [
          refunded({ id: 'full', status: 'refunded', refundedAmountCents: 6360 }),
          refunded({ id: 'cancelled', status: 'cancelled' }),
          refunded({ id: 'none', refundedAmountCents: 0 }),
          refunded({ id: 'unset', refundedAmountCents: undefined }),
        ],
      })
    );
    expect(items).toEqual([]);
  });

  it(`stops chasing a partial refund after ${INBOX_REFUND_LOOKBACK_DAYS} days`, () => {
    const items = buildInboxItems(
      sources({
        refundedRegistrations: [
          refunded({ id: 'old', lastRefundAt: ago((INBOX_REFUND_LOOKBACK_DAYS + 1) * DAY) }),
          refunded({ id: 'recent', lastRefundAt: ago((INBOX_REFUND_LOOKBACK_DAYS - 1) * DAY) }),
        ],
      })
    );
    expect(keys(items)).toEqual(['refund-partial:recent:2000']);
  });

  it('falls back to updatedAt, a generic title and no name when those are missing', () => {
    const [item] = buildInboxItems(
      sources({
        refundedRegistrations: [
          refunded({ lastRefundAt: undefined, updatedAt: ago(DAY), customerName: '  ' }),
        ],
      })
    );
    expect(item.occurredAt).toBe(ago(DAY).toISOString());
    expect(item.title).toBe('Class registration');
    expect(item.detail).toBe('$20.00 of $63.60 refunded in Square');
  });
});

describe('refunds to check (#144)', () => {
  type Review = InboxSources['refundReviews'][number];
  const review = (overrides: Partial<Review> = {}): Review => ({
    id: 'reg-1',
    classId: 'cls-1',
    customerName: 'Olive Thompson',
    status: 'confirmed',
    refundReviewAt: ago(2 * HOUR),
    refundReviewAmountCents: 10000,
    refundReviewId: 'rf-1',
    ...overrides,
  });
  const pottery = { id: 'cls-1', name: 'Wheel Pottery', sessions: [] };

  it('asks whether a refund on a shared sale was for the class', () => {
    const items = buildInboxItems(sources({ refundReviews: [review()], classes: [pottery] }));
    expect(items).toEqual([
      {
        key: 'refund-review:reg-1:rf-1',
        kind: 'refund-review',
        title: 'Wheel Pottery',
        detail:
          '$100.00 refunded in Square on a sale that included this class. Was it the class? · Olive Thompson',
        href: '/classes/cls-1/roster',
        actionLabel: 'Review',
        occurredAt: ago(2 * HOUR).toISOString(),
        urgent: false,
      },
    ]);
    expect(INBOX_KIND_LABELS['refund-review']).toBe('Check refund');
  });

  it('a second flagged refund is a new key', () => {
    const [a] = buildInboxItems(sources({ refundReviews: [review()] }));
    const [b] = buildInboxItems(sources({ refundReviews: [review({ refundReviewId: 'rf-2' })] }));
    expect(a.key).not.toBe(b.key);
  });

  it('leaves out settled, unflagged and old reviews', () => {
    const items = buildInboxItems(
      sources({
        refundReviews: [
          review({ id: 'refunded', status: 'refunded' }),
          review({ id: 'cancelled', status: 'cancelled' }),
          review({ id: 'none', refundReviewAt: undefined }),
          review({ id: 'old', refundReviewAt: ago((INBOX_REFUND_LOOKBACK_DAYS + 1) * DAY) }),
        ],
      })
    );
    expect(items).toEqual([]);
  });

  it('falls back to a generic title, the time in the key and no name', () => {
    const [item] = buildInboxItems(
      sources({
        refundReviews: [
          review({ customerName: '', refundReviewId: undefined, refundReviewAmountCents: undefined }),
        ],
      })
    );
    expect(item.title).toBe('Class registration');
    expect(item.key).toBe(`refund-review:reg-1:${ago(2 * HOUR).getTime()}`);
    expect(item.detail).toBe(
      '$0.00 refunded in Square on a sale that included this class. Was it the class?'
    );
  });
});

describe('cancellation requests', () => {
  const request = (overrides: Record<string, unknown> = {}) => ({
    id: 'reg-1',
    classId: 'cls-1',
    customerName: 'Olive Thompson',
    confirmationNumber: 'MS-ABC234',
    status: 'confirmed' as const,
    cancellationRequestedAt: ago(3 * HOUR),
    freeCancellationUntil: new Date('2026-10-24T14:00:00.000Z'),
    ...overrides,
  });
  const pottery = { id: 'cls-1', name: 'Wheel Pottery', sessions: [] };

  it('asks Katie to cancel and refund', () => {
    const items = buildInboxItems(
      sources({ cancellationRequests: [request()], classes: [pottery] })
    );
    expect(items).toEqual([
      {
        key: `cancellation-request:reg-1:${ago(3 * HOUR).getTime()}`,
        kind: 'cancellation-request',
        title: 'Wheel Pottery',
        detail:
          'Asked to cancel before the free cancellation date (Sat, Oct 24 at 10:00 AM) · Olive Thompson · MS-ABC234',
        href: '/classes/cls-1/roster',
        actionLabel: 'Cancel & refund',
        occurredAt: ago(3 * HOUR).toISOString(),
        urgent: false,
      },
    ]);
    expect(INBOX_KIND_LABELS['cancellation-request']).toBe('Cancel request');
  });

  it('leaves once the registration is cancelled or refunded', () => {
    const items = buildInboxItems(
      sources({
        cancellationRequests: [
          request({ id: 'a', status: 'cancelled' }),
          request({ id: 'b', status: 'refunded' }),
          request({ id: 'c', cancellationRequestedAt: undefined }),
        ],
      })
    );
    expect(items).toEqual([]);
  });

  it('falls back when the class or deadline is unknown', () => {
    const [item] = buildInboxItems(
      sources({
        cancellationRequests: [
          request({ freeCancellationUntil: undefined, customerName: '', confirmationNumber: undefined }),
        ],
      })
    );
    expect(item.title).toBe('Class registration');
    expect(item.detail).toBe('Asked to cancel before the free cancellation date');
  });
});

describe('sorting', () => {
  it('failed charges, urgent agreements, stale then new inquiries, then the rest by age', () => {
    const items = buildInboxItems(
      sources({
        inquiries: [inquiry('fresh', ago(HOUR)), inquiry('stale', ago(4 * DAY))],
        charges: [charge('chg-1', 'failed', ago(10 * DAY))],
        classes: [
          { id: 'soon', name: 'Soon', sessions: [{ dateTime: ahead(5 * HOUR) }] },
          { id: 'later', name: 'Later', sessions: [{ dateTime: ahead(5 * DAY) }] },
        ],
        agreementRequests: [request('r1', 'soon'), request('r2', 'later')],
        craftClubMembers: [member('m1', 'requested')],
        needsAttention: [group('invoice-overdue', [{ id: 'inv-1', occurredAt: ago(20 * DAY) }])],
        syncConflicts: [{ detectedAt: ago(HOUR) }],
      })
    );
    expect(items.map((i) => i.kind)).toEqual([
      'charge-failed',
      'agreement-unsigned', // within 48h
      'lesson-inquiry', // stale
      'lesson-inquiry', // new
      'agreement-unsigned', // has a deadline, so first among the rest
      'invoice-overdue', // 20 days
      'craft-club-requested', // 2 days
      'sync-conflicts', // 1 hour
    ]);
    expect(items[2].key).toBe('lesson-inquiry:stale');
  });

  it('ranks by kind and urgency', () => {
    expect(inboxRank({ kind: 'charge-failed', urgent: true })).toBe(0);
    expect(inboxRank({ kind: 'agreement-unsigned', urgent: true })).toBe(1);
    expect(inboxRank({ kind: 'agreement-unsigned', urgent: false })).toBe(4);
    expect(inboxRank({ kind: 'lesson-inquiry', urgent: true })).toBe(2);
    expect(inboxRank({ kind: 'lesson-inquiry', urgent: false })).toBe(3);
    expect(inboxRank({ kind: 'sync-conflicts', urgent: false })).toBe(4);
  });

  it('orders deadlines soonest first and ties by key', () => {
    const base = {
      kind: 'agreement-unsigned' as const,
      title: '',
      href: '/',
      actionLabel: '',
      occurredAt: NOW.toISOString(),
      urgent: false,
    };
    const sorted = sortInboxItems([
      { ...base, key: 'b', dueAt: ahead(3 * DAY).toISOString() },
      { ...base, key: 'a', dueAt: ahead(4 * DAY).toISOString() },
      { ...base, kind: 'sync-conflicts', key: 'd' },
      { ...base, kind: 'sync-conflicts', key: 'c' },
    ]);
    expect(keys(sorted)).toEqual(['b', 'a', 'c', 'd']);
  });
});

describe('staff hours', () => {
  it('is one row for every shift waiting, and a new key when one is added', () => {
    const shift = { updatedAt: ago(HOUR), startTime: '12:00', endTime: '14:30' };
    const [one] = buildInboxItems(sources({ openWorkShifts: [shift] }));
    expect(one).toMatchObject({
      kind: 'staff-hours',
      title: '1 shift to approve',
      detail: '2 h 30 min not yet in Square',
      href: '/staff-hours',
    });
    const [two] = buildInboxItems(sources({ openWorkShifts: [shift, shift] }));
    expect(two.title).toBe('2 shifts to approve');
    expect(two.key).not.toBe(one.key);
  });
});

describe('sorting out what is done', () => {
  const at = (kind: InboxItem['kind'], days: number, extra: Partial<InboxItem> = {}): InboxItem => ({
    key: `${kind}:x`,
    kind,
    title: 'X',
    href: '/',
    actionLabel: 'Review',
    occurredAt: ago(days * DAY).toISOString(),
    urgent: false,
    ...extra,
  });
  const record = (item: InboxItem, extra: Partial<InboxDismissal>): InboxDismissal => ({
    key: item.key,
    kind: item.kind,
    ...extra,
  });

  it('clears an item nobody acted on after 45 days', () => {
    const waiting = at('waitlist-follow-up', 44);
    expect(sortOutInbox([waiting], [], NOW)).toEqual({ items: [waiting], done: [] });
    const old = at('waitlist-follow-up', 45);
    expect(sortOutInbox([old], [], NOW)).toEqual({
      items: [],
      done: [{ item: old, reason: 'cleared', at: NOW.toISOString() }],
    });
  });

  it.each([
    'charge-failed',
    'hope-unsubmitted',
    'invoice-overdue',
    'instructor-payout',
    'cancellation-request',
    'staff-hours',
  ] as const)('never clears %s: it stays until settled', (kind) => {
    expect(sortOutInbox([at(kind, 200)], [], NOW).items).toHaveLength(1);
  });

  it('never clears an item with a deadline still ahead', () => {
    const signing = at('agreement-unsigned', 60, { dueAt: ahead(DAY).toISOString() });
    expect(sortOutInbox([signing], [], NOW).items).toEqual([signing]);
  });

  it('puts back an item marked done, until it is marked done again', () => {
    const item = at('registration-note', 5);
    const back = record(item, { dismissedAt: ago(2 * DAY), restoredAt: ago(DAY) });
    expect(sortOutInbox([item], [back], NOW).items).toEqual([item]);
    const again = { ...back, dismissedAt: ago(HOUR) };
    expect(sortOutInbox([item], [again], NOW)).toEqual({
      items: [],
      done: [{ item, reason: 'marked-done', at: ago(HOUR).toISOString() }],
    });
  });

  it('gives an item put back after clearing another 45 days', () => {
    const item = at('craft-club-requested', 80);
    expect(
      sortOutInbox([item], [record(item, { restoredAt: ago(44 * DAY) })], NOW).items
    ).toHaveLength(1);
    expect(
      sortOutInbox([item], [record(item, { restoredAt: ago(46 * DAY) })], NOW).done
    ).toHaveLength(1);
  });

  it('lists the last 45 days of done, newest first', () => {
    const items = [
      at('waitlist-follow-up', 50),
      at('sync-conflicts', 91),
      at('registration-note', 3),
    ];
    const { done } = sortOutInbox(
      items,
      [record(items[2], { dismissedAt: ago(DAY) })],
      NOW
    );
    expect(done.map((d) => d.item.kind)).toEqual(['registration-note', 'waitlist-follow-up']);
  });

  it('stops counting a never-contacted inquiry after 45 days', () => {
    const items = buildInboxItems(
      sources({ inquiries: [inquiry('a', ago(40 * DAY)), inquiry('b', ago(46 * DAY))] })
    );
    expect(items.map((i) => i.title)).toEqual(['1 older inquiry never contacted']);
  });
});

describe('dismissals', () => {
  it('filters dismissed keys and leaves the rest in order', () => {
    const items = buildInboxItems(
      sources({ inquiries: [inquiry('a', ago(2 * HOUR)), inquiry('b', ago(HOUR))] })
    );
    expect(keys(withoutDismissed(items, new Set(['lesson-inquiry:a'])))).toEqual([
      'lesson-inquiry:b',
    ]);
  });

  it('accepts only well-formed keys', () => {
    expect(isWellFormedInboxKey('charge-failed:chg-1:123')).toBe(true);
    expect(isWellFormedInboxKey('lesson-inquiry:abc')).toBe(true);
    expect(isWellFormedInboxKey('')).toBe(false);
    expect(isWellFormedInboxKey('no-colon')).toBe(false);
    expect(isWellFormedInboxKey('a:b/c')).toBe(false);
    expect(isWellFormedInboxKey('a:b c')).toBe(false);
    expect(isWellFormedInboxKey('Upper:b')).toBe(false);
    expect(isWellFormedInboxKey(`a:${'x'.repeat(400)}`)).toBe(false);
    expect(isWellFormedInboxKey(42)).toBe(false);
  });

  it('reads the kind back off a key', () => {
    expect(inboxKindOfKey('charge-failed:chg-1:1')).toBe('charge-failed');
    expect(inboxKindOfKey('lesson-inquiries-older:2:x')).toBe('lesson-inquiries-older');
    expect(inboxKindOfKey('mystery:1')).toBeUndefined();
  });

  it('labels every kind', () => {
    for (const label of Object.values(INBOX_KIND_LABELS)) {
      expect(label.length).toBeGreaterThan(0);
    }
  });
});

describe('uncleared contract instructors', () => {
  const entry = (id: string, at: Date) => ({
    instructor: { id, name: 'Robin Ashfield' },
    missing: ['background-check' as const, 'payment-setup' as const],
    nextSessionAt: at,
    nextClass: { id: `class-${id}`, name: 'Stained Glass Basics' },
  });

  it('lists one inside the window, linking to their form', () => {
    const at = ahead(10 * DAY);
    const [item] = buildInboxItems(sources({ instructorsNotReady: [entry('i1', at)] }));

    expect(item).toMatchObject({
      key: `instructor-not-ready:i1:${at.getTime()}`,
      kind: 'instructor-not-ready',
      detail: 'Missing background check and payment setup',
      href: '/instructors?edit=i1',
      actionLabel: 'Update',
      dueAt: at.toISOString(),
      urgent: false,
    });
    expect(item.title).toMatch(/^Robin Ashfield for .+’s Stained Glass Basics$/);
  });

  it('leaves out a class further off than the window, or already started', () => {
    expect(
      buildInboxItems(
        sources({
          instructorsNotReady: [
            entry('far', ahead((INBOX_INSTRUCTOR_READINESS_WINDOW_DAYS + 1) * DAY)),
            entry('past', ago(HOUR)),
          ],
        })
      )
    ).toEqual([]);
  });

  it('is urgent inside a week and ranks with urgent agreements, above inquiries', () => {
    const items = buildInboxItems(
      sources({
        inquiries: [inquiry('q1', ago(HOUR))],
        instructorsNotReady: [entry('soon', ahead(3 * DAY))],
      })
    );

    expect(items.map((i) => i.kind)).toEqual(['instructor-not-ready', 'lesson-inquiry']);
    expect(items[0].urgent).toBe(true);
    expect(inboxRank(items[0])).toBe(1);
  });

  it('builds a key the dismissal route accepts', () => {
    const [item] = buildInboxItems(
      sources({ instructorsNotReady: [entry('i1', ahead(2 * DAY))] })
    );
    expect(isWellFormedInboxKey(item.key)).toBe(true);
    expect(inboxKindOfKey(item.key)).toBe('instructor-not-ready');
  });
});

describe('classes under their minimum', () => {
  const cls = (
    overrides: Partial<InboxMinimumClass> & { firstIn?: number } = {}
  ): InboxMinimumClass => {
    const { firstIn = 2 * DAY, ...rest } = overrides;
    return {
      id: 'cls-1',
      name: 'Block Printing',
      status: 'published',
      minimumEnrollment: 4,
      sessions: [{ dateTime: ahead(firstIn) }, { dateTime: ahead(firstIn + 7 * DAY) }],
      ...rest,
    };
  };
  const build = (classes: InboxMinimumClass[], seats: Record<string, number> = {}) =>
    buildInboxItems(
      sources({ minimumClasses: classes, confirmedSeats: new Map(Object.entries(seats)) })
    ).filter((i) => i.kind === 'class-under-minimum');

  it('lists a published class short of its minimum within the window', () => {
    const [item] = build([cls()], { 'cls-1': 1 });
    expect(item).toEqual({
      key: `class-under-minimum:cls-1:${ahead(2 * DAY).getTime()}`,
      kind: 'class-under-minimum',
      title: 'Friday’s Block Printing',
      detail: '1 of 4 needed · Fri, Oct 16 · 3:10 PM',
      href: '/classes/cls-1/roster',
      actionLabel: 'Review',
      occurredAt: new Date(ahead(2 * DAY).getTime() - INBOX_UNDER_MINIMUM_WINDOW_DAYS * DAY).toISOString(),
      dueAt: ahead(2 * DAY).toISOString(),
      urgent: true,
    });
    expect(INBOX_KIND_LABELS['class-under-minimum']).toBe('Under minimum');
  });

  it('counts a class with no confirmed seats as zero', () => {
    expect(build([cls()])[0].detail).toMatch(/^0 of 4 needed/);
  });

  it('leaves once the minimum is met', () => {
    expect(build([cls()], { 'cls-1': 4 })).toEqual([]);
    expect(build([cls()], { 'cls-1': 6 })).toEqual([]);
  });

  it('is not urgent until three days out', () => {
    expect(build([cls({ firstIn: 3 * DAY })])[0].urgent).toBe(true);
    expect(build([cls({ firstIn: 3 * DAY + HOUR })])[0].urgent).toBe(false);
  });

  it('only covers the week before the first session', () => {
    expect(build([cls({ firstIn: 7 * DAY })])).toHaveLength(1);
    expect(build([cls({ firstIn: 7 * DAY + HOUR })])).toEqual([]);
    // Started already: a series under its minimum is running anyway.
    expect(build([cls({ firstIn: -HOUR })])).toEqual([]);
  });

  it('ignores drafts, cancelled classes and classes with no minimum', () => {
    expect(build([cls({ status: 'draft' })])).toEqual([]);
    expect(build([cls({ status: 'cancelled' })])).toEqual([]);
    expect(build([cls({ minimumEnrollment: undefined })])).toEqual([]);
    expect(build([cls({ minimumEnrollment: null })])).toEqual([]);
    expect(build([cls({ minimumEnrollment: 0 })])).toEqual([]);
    expect(build([cls({ sessions: [] })])).toEqual([]);
  });

  it('keys on the first session, so a rescheduled class comes back after Mark done', () => {
    const [before] = build([cls({ firstIn: 2 * DAY })]);
    const [after] = build([cls({ firstIn: 4 * DAY })]);
    expect(before.key).not.toBe(after.key);
  });

  it('uses the earliest session even when they are out of order', () => {
    const [item] = build([
      cls({ sessions: [{ dateTime: ahead(9 * DAY) }, { dateTime: ahead(2 * DAY) }] }),
    ]);
    expect(item.dueAt).toBe(ahead(2 * DAY).toISOString());
  });

  it('ranks urgent rows with the other near deadlines', () => {
    expect(inboxRank({ kind: 'class-under-minimum', urgent: true })).toBe(1);
    expect(inboxRank({ kind: 'class-under-minimum', urgent: false })).toBe(4);
  });

  it('selects only the classes worth counting seats for', () => {
    const picked = classesForMinimumCheck(
      [cls({ id: 'a' }), cls({ id: 'b', status: 'draft' }), cls({ id: 'c', firstIn: 10 * DAY })],
      NOW
    );
    expect(picked.map((c) => c.id)).toEqual(['a']);
  });
});

describe('customer notes on registrations', () => {
  const cls = { id: 'cls-wreath', name: 'Wreath Making', sessions: [] };
  const reg = (
    overrides: Partial<InboxSources['notedRegistrations'][number]> = {}
  ): InboxSources['notedRegistrations'][number] => ({
    id: 'reg-1',
    classId: 'cls-wreath',
    customerName: 'Robin Ashfield',
    status: 'confirmed',
    notes: 'Coming with a friend in a wheelchair, is the room step-free?',
    createdAt: ago(2 * HOUR),
    ...overrides,
  });
  const mt = (
    overrides: Partial<InboxSources['notedMusicTogetherRegistrations'][number]> = {}
  ): InboxSources['notedMusicTogetherRegistrations'][number] => ({
    id: 'mtr-1',
    sectionId: 'sec-tue',
    adultFirstName: 'Olive',
    adultLastName: 'Thompson',
    status: 'confirmed',
    accommodations: 'Peanut allergy',
    createdAt: ago(DAY),
    ...overrides,
  });
  const build = (overrides: Partial<InboxSources>) =>
    buildInboxItems(sources({ classes: [cls], ...overrides })).filter(
      (i) => i.kind === 'registration-note'
    );

  it('lists a class registration with a note, linking to it on the roster', () => {
    const [item] = build({ notedRegistrations: [reg()] });
    expect(item).toMatchObject({
      key: 'registration-note:reg-1',
      title: 'Wreath Making',
      detail: '“Coming with a friend in a wheelchair, is the room step-free?” · Robin Ashfield',
      href: '/classes/cls-wreath/roster?registration=reg-1',
      actionLabel: 'Read',
      occurredAt: ago(2 * HOUR).toISOString(),
      urgent: false,
    });
    expect(INBOX_KIND_LABELS['registration-note']).toBe('Note');
  });

  it('skips registrations without a note, or with only whitespace', () => {
    expect(build({ notedRegistrations: [reg({ notes: undefined }), reg({ notes: '  \n ' })] })).toEqual([]);
  });

  it('skips cancelled, refunded and unpaid registrations', () => {
    expect(
      build({
        notedRegistrations: [
          reg({ id: 'a', status: 'cancelled' }),
          reg({ id: 'b', status: 'refunded' }),
          reg({ id: 'c', status: 'pending' }),
        ],
      })
    ).toEqual([]);
  });

  it('keeps a no-show: the note was there to be read before the class', () => {
    expect(build({ notedRegistrations: [reg({ status: 'no-show' })] })).toHaveLength(1);
  });

  it('stops listing a note older than the lookback', () => {
    const edge = INBOX_NOTE_LOOKBACK_DAYS * DAY;
    expect(build({ notedRegistrations: [reg({ createdAt: ago(edge - HOUR) })] })).toHaveLength(1);
    expect(build({ notedRegistrations: [reg({ createdAt: ago(edge + HOUR) })] })).toEqual([]);
  });

  it('keys on the registration, so a staff edit to the note does not bring it back', () => {
    const [before] = build({ notedRegistrations: [reg()] });
    const [after] = build({ notedRegistrations: [reg({ notes: 'Edited by staff: handled' })] });
    expect(after.key).toBe(before.key);
    expect(isWellFormedInboxKey(before.key)).toBe(true);
    expect(inboxKindOfKey(before.key)).toBe('registration-note');
  });

  it('falls back to a generic title when the class is not loaded', () => {
    const [item] = build({ classes: [], notedRegistrations: [reg()] });
    expect(item.title).toBe('Class registration');
  });

  it('lists Music Together accommodations under the section name', () => {
    const [item] = build({
      notedMusicTogetherRegistrations: [mt()],
      sectionNames: new Map([['sec-tue', 'Fall 2026 · Tuesdays 10am']]),
    });
    expect(item).toMatchObject({
      key: 'registration-note:mt-mtr-1',
      title: 'Music Together · Fall 2026 · Tuesdays 10am',
      detail: '“Peanut allergy” · Olive Thompson',
      href: '/music-together',
    });
    expect(isWellFormedInboxKey(item.key)).toBe(true);
  });

  it('skips Music Together registrations with no accommodations or that were cancelled', () => {
    expect(
      build({
        notedMusicTogetherRegistrations: [
          mt({ id: 'a', accommodations: undefined }),
          mt({ id: 'b', accommodations: ' ' }),
          mt({ id: 'c', status: 'cancelled' }),
          mt({ id: 'd', status: 'pending' }),
        ],
      })
    ).toEqual([]);
  });

  it('ranks notes with everything else, oldest waiting first', () => {
    const items = build({
      notedRegistrations: [reg({ id: 'new', createdAt: ago(HOUR) }), reg({ id: 'old', createdAt: ago(3 * DAY) })],
    });
    expect(items.map((i) => i.key)).toEqual(['registration-note:old', 'registration-note:new']);
    expect(inboxRank({ kind: 'registration-note', urgent: false })).toBe(4);
  });
});

describe('noteExcerpt', () => {
  it('folds a multi-line note onto one line', () => {
    expect(noteExcerpt('  Line one\n\nline   two ')).toBe('Line one line two');
  });

  it('clips a long note with an ellipsis', () => {
    const clipped = noteExcerpt('word '.repeat(60));
    expect(clipped.length).toBeLessThanOrEqual(INBOX_NOTE_EXCERPT_LENGTH);
    expect(clipped.endsWith('…')).toBe(true);
  });

  it('leaves a short note alone', () => {
    expect(noteExcerpt('Left-handed')).toBe('Left-handed');
  });
});

describe('waitlist follow-up', () => {
  const followUp = {
    categoryId: 'cat-1',
    categoryName: 'Stained Glass Studio Series',
    people: [
      { email: 'robin@example.com', waitedFor: 'Studio', joinedAt: '', offers: [], signups: [] },
    ],
    openClasses: [
      { classId: 'a', name: 'A', when: '', price: '', url: '' },
      { classId: 'b', name: 'B', when: '', price: '', url: '' },
    ],
    latestSignupAt: '2026-10-01T12:00:00.000Z',
    latestClassAt: '2026-10-10T12:00:00.000Z',
  };
  const item = (f = followUp) => buildInboxItems(sources({ waitlistFollowUps: [f] }))[0];

  it('is one row per category, with a key the dismissal accepts', () => {
    expect(item()).toMatchObject({
      kind: 'waitlist-follow-up',
      title: 'Stained Glass Studio Series',
      detail: '1 from the waitlist to tell about 2 open classes',
      href: '/classes/waitlist-follow-up',
      occurredAt: '2026-10-10T12:00:00.000Z',
      urgent: false,
    });
    expect(isWellFormedInboxKey(item().key)).toBe(true);
  });

  it('stays dismissed as people book and classes fill, and comes back for a new class', () => {
    expect(item({ ...followUp, openClasses: followUp.openClasses.slice(1) }).key).toBe(item().key);
    expect(item({ ...followUp, latestClassAt: '2026-10-12T12:00:00.000Z' }).key).not.toBe(item().key);
  });
});

describe('instructors ready to pay', () => {
  const due = {
    instructorId: 'inst-1',
    instructorName: 'Fern Alder',
    owedCents: 39000,
    classNames: ['Evergreen Wreaths', 'Felted Ornaments'],
    firstSessionAt: new Date('2026-10-10T18:00:00Z'),
    lastSessionAt: new Date('2026-10-12T18:00:00Z'),
  };
  const item = (d = due) => buildInboxItems(sources({ instructorPayoutsDue: [d] }))[0];

  it('says who, how much and for what, and links to the class payouts tab', () => {
    expect(item()).toMatchObject({
      kind: 'instructor-payout',
      title: 'Fern Alder',
      detail: '$390.00 · Evergreen Wreaths, Felted Ornaments',
      href: '/payouts?tab=classes',
      occurredAt: '2026-10-10T18:00:00.000Z',
      urgent: false,
    });
    expect(isWellFormedInboxKey(item().key)).toBe(true);
  });

  it('comes back after Mark done when another class finishes or the amount changes', () => {
    expect(item({ ...due, owedCents: 40000 }).key).not.toBe(item().key);
    expect(
      item({ ...due, lastSessionAt: new Date('2026-10-14T18:00:00Z') }).key
    ).not.toBe(item().key);
  });
});

describe('the class calendar', () => {
  const cls = (id: string, daysAhead: number, extra: Partial<Class> = {}): Class => ({
    id,
    name: 'Copper Earrings',
    description: 'Invented.',
    sessions: [{ dateTime: ahead(daysAhead * DAY) }],
    durationMinutes: 90,
    capacity: 8,
    priceCents: 4500,
    skillLevel: 'beginner',
    status: 'published',
    createdAt: NOW,
    updatedAt: NOW,
    ...extra,
  });

  it('lists a dated draft, opening its form', () => {
    const [item] = buildInboxItems(
      sources({ calendarClasses: [cls('d', 20, { status: 'draft' })] })
    );
    expect(item).toMatchObject({
      key: `class-draft:d:${ahead(20 * DAY).getTime()}`,
      kind: 'class-draft',
      title: 'Copper Earrings',
      detail: 'Tue, Nov 3 · publish it or move the date',
      href: '/classes?edit=d',
      actionLabel: 'Open draft',
      dueAt: ahead(20 * DAY).toISOString(),
    });
    expect(isWellFormedInboxKey(item.key)).toBe(true);
  });

  it('lists a class filling slowly, and points at people who can be emailed', () => {
    const input = { calendarClasses: [cls('s', 12)], heldSeats: new Map([['s', 2]]) };
    expect(buildInboxItems(sources(input))[0]).toMatchObject({
      kind: 'class-slow',
      detail: '2 of 8 seats · Mon, Oct 26',
      href: '/classes/s/roster',
      actionLabel: 'View class',
    });
    const offer = { classId: 's', name: 'Copper Earrings', when: '', price: '', url: '' };
    const withPeople = buildInboxItems(
      sources({
        ...input,
        waitlistFollowUps: [
          {
            categoryId: 'copper',
            categoryName: 'Copper',
            people: [
              {
                email: 'robin@example.com',
                waitedFor: 'Copper',
                joinedAt: ago(DAY).toISOString(),
                offers: [offer],
                signups: [],
              },
            ],
            openClasses: [offer],
            latestSignupAt: ago(DAY).toISOString(),
            latestClassAt: ago(DAY).toISOString(),
          },
        ],
      })
    ).find((i) => i.kind === 'class-slow');
    expect(withPeople).toMatchObject({
      href: '/classes/waitlist-follow-up',
      actionLabel: 'Email waitlist',
    });
  });

  it('lists a full class enough people are waiting for', () => {
    const [item] = buildInboxItems(
      sources({
        calendarClasses: [cls('f', 5)],
        heldSeats: new Map([['f', 8]]),
        waitlistCounts: new Map([['f', 7]]),
      })
    );
    expect(item).toMatchObject({
      kind: 'class-wanted',
      detail: 'Full, 7 waiting · add another date',
    });
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * getInbox reads, hands everything to the domain builder and drops dismissed
 * keys. The freshness rules are pinned in `inbox.spec.ts`; this pins what is
 * read, that it is the whole studio, and that dismissals are honoured.
 * All people are invented.
 */
const mocks = vi.hoisted(() => ({
  collectNeedsAttention: vi.fn(),
  findInquiries: vi.fn(),
  findMembers: vi.fn(),
  findAgreements: vi.fn(),
  findPendingConflicts: vi.fn(),
  findOpenWorkShifts: vi.fn(),
  findClass: vi.fn(),
  findDismissals: vi.fn(),
  findWithRefunds: vi.fn(),
  findWithRefundReviewSince: vi.fn(),
  findWithCancellationRequestSince: vi.fn(),
  findInstructors: vi.fn(),
  findUpcomingClasses: vi.fn(),
  countSeats: vi.fn(),
  countWaitlists: vi.fn(),
  findCreatedSince: vi.fn(),
  findMtCreatedSince: vi.fn(),
  findSection: vi.fn(),
  loadWaitlistFollowUps: vi.fn(),
  loadInstructorPayoutsDue: vi.fn(),
}));

vi.mock('@maple/firebase/maple-functions/class-waitlist', () => ({
  loadWaitlistFollowUps: mocks.loadWaitlistFollowUps,
}));

vi.mock('@maple/firebase/maple-functions/payouts', () => ({
  loadInstructorPayoutsDue: mocks.loadInstructorPayoutsDue,
}));

vi.mock('@maple/firebase/database', () => ({
  LessonInquiryRepository: { findAll: mocks.findInquiries },
  CraftClubMemberRepository: { findAll: mocks.findMembers },
  AgreementRequestRepository: { findAll: mocks.findAgreements },
  SyncConflictRepository: { findPending: mocks.findPendingConflicts },
  WorkShiftRepository: { findOpen: mocks.findOpenWorkShifts },
  ClassRepository: { findById: mocks.findClass, findAll: mocks.findUpcomingClasses },
  ClassWaitlistRepository: { countsByClass: mocks.countWaitlists },
  InstructorRepository: { findAll: mocks.findInstructors },
  InboxDismissalRepository: { findByKeys: mocks.findDismissals },
  RegistrationRepository: {
    findWithRefunds: mocks.findWithRefunds,
    findWithRefundReviewSince: mocks.findWithRefundReviewSince,
    findWithCancellationRequestSince: mocks.findWithCancellationRequestSince,
    countByClassId: mocks.countSeats,
    findCreatedSince: mocks.findCreatedSince,
  },
  MusicTogetherRegistrationRepository: { findCreatedSince: mocks.findMtCreatedSince },
  MusicTogetherSectionRepository: { findById: mocks.findSection },
}));

vi.mock('@maple/firebase/maple-functions/get-needs-attention', () => ({
  collectNeedsAttention: mocks.collectNeedsAttention,
}));

import { getInbox } from './get-inbox';

const NOW = new Date('2026-10-14T19:10:00Z');
const HOUR = 3_600_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  mocks.collectNeedsAttention.mockResolvedValue({
    groups: [
      {
        kind: 'lesson-unbilled',
        title: '',
        because: '',
        rows: [
          {
            kind: 'lesson-unbilled',
            id: 'les-9',
            label: 'Robin Ashfield',
            detail: 'Taught Oct 12, 2026, never invoiced',
            href: '/students/stu-1?chargeLesson=les-9',
            resolution: 'navigate',
            occurredAt: new Date(NOW.getTime() - 48 * HOUR).toISOString(),
          },
        ],
      },
    ],
    students: [{ id: 'stu-1', name: 'Robin Ashfield' }],
    lessons: [
      // Past and cancelled lessons are not "next".
      { studentId: 'stu-1', scheduledAt: new Date(NOW.getTime() - HOUR), status: 'scheduled' },
      { studentId: 'stu-1', scheduledAt: new Date(NOW.getTime() + HOUR), status: 'cancelled' },
      { studentId: 'stu-1', scheduledAt: new Date('2026-10-21T19:30:00Z'), status: 'scheduled' },
      { studentId: 'stu-1', scheduledAt: new Date('2026-10-28T19:30:00Z'), status: 'scheduled' },
    ],
    charges: [
      {
        id: 'chg-1',
        studentId: 'stu-1',
        status: 'failed',
        amountCents: 3500,
        lastError: 'Card declined',
        resolvedAt: new Date(NOW.getTime() - 5 * HOUR),
        updatedAt: new Date(NOW.getTime() - 5 * HOUR),
      },
    ],
  });
  mocks.findOpenWorkShifts.mockResolvedValue([]);
  mocks.findInquiries.mockResolvedValue([
    {
      id: 'inq-1',
      status: 'new',
      submittedAt: new Date(NOW.getTime() - 2 * HOUR),
      contactName: 'Olive Thompson',
      interest: 'Violin',
      studentAge: 6,
      formName: 'Suzuki form',
    },
  ]);
  mocks.findMembers.mockResolvedValue([
    {
      id: 'm-1',
      status: 'requested',
      name: 'Test Member',
      email: 'member@example.com',
      createdAt: new Date(NOW.getTime() - 24 * HOUR),
      updatedAt: new Date(NOW.getTime() - 24 * HOUR),
    },
  ]);
  mocks.findAgreements.mockResolvedValue([
    { id: 'r-1', status: 'pending', classId: 'cls-1', createdAt: new Date(NOW.getTime() - 72 * HOUR) },
    { id: 'r-2', status: 'pending', classId: 'cls-1', createdAt: new Date(NOW.getTime() - 24 * HOUR) },
    { id: 'r-3', status: 'pending', classId: 'cls-gone', createdAt: new Date(NOW.getTime() - 24 * HOUR) },
    { id: 'r-4', status: 'pending', createdAt: new Date(NOW.getTime() - 24 * HOUR) },
  ]);
  mocks.findClass.mockImplementation(async (id: string) =>
    id === 'cls-1'
      ? {
          id,
          name: 'Stained Glass',
          sessions: [{ dateTime: new Date('2026-10-14T22:00:00Z') }],
        }
      : undefined
  );
  mocks.findPendingConflicts.mockResolvedValue([]);
  mocks.findDismissals.mockResolvedValue([]);
  mocks.findWithRefunds.mockResolvedValue([]);
  mocks.findWithRefundReviewSince.mockResolvedValue([]);
  mocks.findWithCancellationRequestSince.mockResolvedValue([]);
  mocks.findInstructors.mockResolvedValue([]);
  mocks.findUpcomingClasses.mockResolvedValue([]);
  mocks.findCreatedSince.mockResolvedValue([]);
  mocks.findMtCreatedSince.mockResolvedValue([]);
  mocks.findSection.mockResolvedValue(undefined);
  mocks.loadWaitlistFollowUps.mockResolvedValue([]);
  mocks.loadInstructorPayoutsDue.mockResolvedValue([]);
  mocks.countWaitlists.mockResolvedValue({});
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getInbox', () => {
  it('reads the whole studio and only what each kind needs', async () => {
    await getInbox();
    expect(mocks.collectNeedsAttention).toHaveBeenCalledWith(undefined, NOW);
    expect(mocks.findInquiries).toHaveBeenCalledWith({ status: 'new' });
    expect(mocks.findAgreements).toHaveBeenCalledWith({ status: 'pending' });
    // Each named class once; requests with no class name nothing.
    expect(mocks.findClass.mock.calls.map(([id]) => id).sort()).toEqual([
      'cls-1',
      'cls-gone',
    ]);
  });

  it('returns every kind, most urgent first', async () => {
    const { items } = await getInbox();
    expect(items.map((i) => i.kind)).toEqual([
      'charge-failed',
      'agreement-unsigned',
      'lesson-inquiry',
      'lesson-unbilled',
      'craft-club-requested',
    ]);
    expect(items[0]).toMatchObject({
      title: 'Robin Ashfield · $35',
      detail: 'Card declined · next lesson Wed, Oct 21',
      href: '/students/stu-1',
    });
    expect(items[1].title).toBe('2 for tonight’s Stained Glass');
  });

  it('asks about exactly the keys it would show, and drops dismissed ones', async () => {
    mocks.findDismissals.mockImplementation(async (keys: string[]) =>
      keys
        .filter((k) => k.startsWith('lesson-inquiry:') || k.startsWith('craft-club'))
        .map((key) => ({ key, kind: 'lesson-inquiry', dismissedAt: NOW }))
    );
    const { items, done } = await getInbox();
    const asked = mocks.findDismissals.mock.calls[0][0] as string[];
    expect(asked).toHaveLength(5);
    expect(items.map((i) => i.kind)).toEqual([
      'charge-failed',
      'agreement-unsigned',
      'lesson-unbilled',
    ]);
    // Still open, so they can be put back.
    expect(done.map((d) => d.reason)).toEqual(['marked-done', 'marked-done']);
  });

  it('lists a category with waitlisters to tell about open classes', async () => {
    mocks.loadWaitlistFollowUps.mockResolvedValue([
      {
        categoryId: 'cat-1',
        categoryName: 'Stained Glass Studio Series',
        people: [
          { email: 'robin@example.com', offers: [] },
          { email: 'olive@example.com', offers: [] },
        ],
        openClasses: [{ classId: 'cls-1' }],
        latestSignupAt: '2026-10-01T12:00:00.000Z',
        latestClassAt: '2026-10-10T12:00:00.000Z',
      },
    ]);
    const { items } = await getInbox();
    expect(items.find((i) => i.kind === 'waitlist-follow-up')).toMatchObject({
      title: 'Stained Glass Studio Series',
      detail: '2 from the waitlist to tell about 1 open class',
      href: '/classes/waitlist-follow-up',
      occurredAt: '2026-10-10T12:00:00.000Z',
    });
  });

  it('includes an uncleared contract instructor teaching soon', async () => {
    mocks.findInstructors.mockResolvedValue([
      {
        id: 'ins-1',
        name: 'Robin Ashfield',
        status: 'active',
        isContractor: true,
        payRate: 0.8,
        payRateType: 'percentage',
        readiness: { contractorAgreement: { signedOn: '2026-10-01' } },
      },
      // Cleared: no row.
      {
        id: 'ins-2',
        name: 'Olive Thompson',
        status: 'active',
        isContractor: true,
        payRate: 0.8,
        payRateType: 'percentage',
        readiness: {
          contractorAgreement: { signedOn: '2026-10-01' },
          backgroundCheck: { clearedOn: '2026-10-02' },
          paymentSetup: { completedOn: '2026-10-03', method: 'w9-on-file' },
        },
      },
    ]);
    mocks.findUpcomingClasses.mockResolvedValue([
      {
        id: 'cls-9',
        name: 'Block Printing',
        instructorId: 'ins-1',
        status: 'published',
        sessions: [{ dateTime: new Date('2026-10-17T14:00:00Z') }],
      },
      {
        id: 'cls-10',
        name: 'Bookbinding',
        instructorId: 'ins-2',
        status: 'published',
        sessions: [{ dateTime: new Date('2026-10-17T14:00:00Z') }],
      },
    ]);

    const { items } = await getInbox();

    expect(mocks.findInstructors).toHaveBeenCalledWith({ status: 'active' });
    expect(mocks.findUpcomingClasses).toHaveBeenCalledWith({ upcoming: true });
    const rows = items.filter((i) => i.kind === 'instructor-not-ready');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: 'Robin Ashfield for Saturday’s Block Printing',
      // A craft class instructor needs no background check, only payment setup.
      detail: 'Missing payment setup',
      href: '/instructors?edit=ins-1',
      urgent: true,
    });
  });

  it('lists a slow class and a full one people wait for, counting only their seats', async () => {
    const DAY = 24 * HOUR;
    const cls = (id: string, days: number) => ({
      id,
      name: `Class ${id}`,
      status: 'published',
      capacity: 8,
      sessions: [{ dateTime: new Date(NOW.getTime() + days * DAY) }],
    });
    mocks.findUpcomingClasses.mockResolvedValue([
      cls('slow', 12),
      cls('full', 30),
      cls('far', 40),
    ]);
    mocks.countWaitlists.mockResolvedValue({ full: 6 });
    mocks.countSeats.mockImplementation(async (id: string) => (id === 'full' ? 8 : 1));

    const { items } = await getInbox();
    expect(mocks.countSeats.mock.calls).toEqual([['slow'], ['full']]);
    expect(
      items.filter((i) => i.kind.startsWith('class-')).map((i) => [i.kind, i.title])
    ).toEqual([
      ['class-slow', 'Class slow'],
      ['class-wanted', 'Class full'],
    ]);
  });

  it('counts confirmed seats only for classes in the minimum window', async () => {
    const DAY = 24 * HOUR;
    const at = (msAhead: number) => [{ dateTime: new Date(NOW.getTime() + msAhead) }];
    mocks.findUpcomingClasses.mockResolvedValue([
      // In the window and short: listed.
      { id: 'cls-short', name: 'Block Printing', status: 'published', minimumEnrollment: 4, sessions: at(2 * DAY) },
      // In the window and full enough: counted, not listed.
      { id: 'cls-full', name: 'Weaving', status: 'published', minimumEnrollment: 2, sessions: at(5 * DAY) },
      // Outside the window, no minimum, or a draft: never counted.
      { id: 'cls-later', name: 'Basketry', status: 'published', minimumEnrollment: 4, sessions: at(9 * DAY) },
      { id: 'cls-nomin', name: 'Clay', status: 'published', sessions: at(2 * DAY) },
      { id: 'cls-draft', name: 'Wreaths', status: 'draft', minimumEnrollment: 4, sessions: at(2 * DAY) },
    ]);
    mocks.countSeats.mockImplementation(async (id: string) => (id === 'cls-short' ? 1 : 3));

    const { items } = await getInbox();

    const confirmedOnly = mocks.countSeats.mock.calls.filter((call) => call.length === 2);
    expect(confirmedOnly).toEqual([
      ['cls-short', ['confirmed']],
      ['cls-full', ['confirmed']],
    ]);
    const rows = items.filter((i) => i.kind === 'class-under-minimum');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      title: 'Friday’s Block Printing',
      href: '/classes/cls-short/roster',
      urgent: true,
    });
    expect(rows[0].detail).toMatch(/^1 of 4 needed · /);
  });

  it('includes pending sync conflicts as one row', async () => {
    mocks.findPendingConflicts.mockResolvedValue([
      { detectedAt: new Date(NOW.getTime() - HOUR) },
      { detectedAt: new Date(NOW.getTime() - 2 * HOUR) },
    ]);
    const { items } = await getInbox();
    expect(items.filter((i) => i.kind === 'sync-conflicts')).toHaveLength(1);
  });

  it('lists an open partial refund with its class name, and reads only that class', async () => {
    mocks.findAgreements.mockResolvedValue([]);
    mocks.findWithRefunds.mockResolvedValue([
      {
        id: 'reg-part',
        classId: 'cls-pottery',
        customerName: 'Test Student',
        status: 'confirmed',
        pricePaidCents: 6360,
        refundedAmountCents: 2000,
        lastRefundAt: new Date(NOW.getTime() - HOUR),
        updatedAt: new Date(NOW.getTime() - HOUR),
      },
      {
        id: 'reg-full',
        classId: 'cls-other',
        status: 'refunded',
        pricePaidCents: 6360,
        refundedAmountCents: 6360,
        updatedAt: new Date(NOW.getTime() - HOUR),
      },
    ]);
    mocks.findClass.mockImplementation(async (id: string) =>
      id === 'cls-pottery' ? { id, name: 'Wheel Pottery', sessions: [] } : undefined
    );

    const { items } = await getInbox();

    // A full refund is done: its class is not even read.
    expect(mocks.findClass.mock.calls.map(([id]) => id)).toEqual(['cls-pottery']);
    expect(items.find((i) => i.kind === 'refund-partial')).toMatchObject({
      key: 'refund-partial:reg-part:2000',
      title: 'Wheel Pottery',
      detail: '$20.00 of $63.60 refunded in Square · Test Student',
      href: '/classes/cls-pottery/roster',
    });
  });

  it('asks about refunds flagged in the last 90 days that are still open', async () => {
    mocks.findAgreements.mockResolvedValue([]);
    mocks.findWithRefundReviewSince.mockResolvedValue([
      {
        id: 'reg-pos',
        classId: 'cls-pottery',
        customerName: 'Test Student',
        status: 'confirmed',
        refundReviewAt: new Date(NOW.getTime() - HOUR),
        refundReviewAmountCents: 10000,
        refundReviewId: 'rf-1',
      },
      {
        id: 'reg-settled',
        classId: 'cls-other',
        status: 'refunded',
        refundReviewAt: new Date(NOW.getTime() - HOUR),
      },
    ]);
    mocks.findClass.mockImplementation(async (id: string) =>
      id === 'cls-pottery' ? { id, name: 'Wheel Pottery', sessions: [] } : undefined
    );

    const { items } = await getInbox();

    expect(mocks.findWithRefundReviewSince).toHaveBeenCalledWith(
      new Date(NOW.getTime() - 90 * 86_400_000)
    );
    expect(mocks.findClass.mock.calls.map(([id]) => id)).toEqual(['cls-pottery']);
    expect(items.find((i) => i.kind === 'refund-review')).toMatchObject({
      key: 'refund-review:reg-pos:rf-1',
      title: 'Wheel Pottery',
      href: '/classes/cls-pottery/roster',
    });
  });

  it('lists customer notes from the last 30 days of registrations', async () => {
    mocks.findAgreements.mockResolvedValue([]);
    mocks.findCreatedSince.mockResolvedValue([
      {
        id: 'reg-note',
        classId: 'cls-pottery',
        customerName: 'Test Student',
        status: 'confirmed',
        notes: 'Left-handed, please save a left-side wheel',
        createdAt: new Date(NOW.getTime() - HOUR),
      },
      // No note: its class is not read.
      {
        id: 'reg-plain',
        classId: 'cls-other',
        customerName: 'Test Student',
        status: 'confirmed',
        createdAt: new Date(NOW.getTime() - HOUR),
      },
    ]);
    mocks.findMtCreatedSince.mockResolvedValue([
      {
        id: 'mtr-1',
        sectionId: 'sec-tue',
        adultFirstName: 'Test',
        adultLastName: 'Parent',
        status: 'confirmed',
        accommodations: 'Peanut allergy',
        createdAt: new Date(NOW.getTime() - 2 * HOUR),
      },
      { id: 'mtr-2', sectionId: 'sec-wed', status: 'confirmed', createdAt: NOW },
    ]);
    mocks.findClass.mockImplementation(async (id: string) =>
      id === 'cls-pottery' ? { id, name: 'Wheel Pottery', sessions: [] } : undefined
    );
    mocks.findSection.mockImplementation(async (id: string) =>
      id === 'sec-tue' ? { id, name: 'Fall · Tuesdays 10am' } : undefined
    );

    const { items } = await getInbox();

    const since = new Date(NOW.getTime() - 30 * 86_400_000);
    expect(mocks.findCreatedSince).toHaveBeenCalledWith(since);
    expect(mocks.findMtCreatedSince).toHaveBeenCalledWith(since);
    expect(mocks.findClass.mock.calls.map(([id]) => id)).toEqual(['cls-pottery']);
    expect(mocks.findSection.mock.calls.map(([id]) => id)).toEqual(['sec-tue']);
    const notes = items.filter((i) => i.kind === 'registration-note');
    expect(notes.map((i) => [i.key, i.title])).toEqual([
      ['registration-note:mt-mtr-1', 'Music Together · Fall · Tuesdays 10am'],
      ['registration-note:reg-note', 'Wheel Pottery'],
    ]);
  });

  it('lists open cancellation requests with the deadline they asked under', async () => {
    mocks.findAgreements.mockResolvedValue([]);
    mocks.findWithCancellationRequestSince.mockResolvedValue([
      {
        id: 'reg-ask',
        classId: 'cls-pottery',
        customerName: 'Test Student',
        confirmationNumber: 'MS-ABC234',
        status: 'confirmed',
        cancellationRequestedAt: new Date(NOW.getTime() - HOUR),
      },
      {
        id: 'reg-done',
        classId: 'cls-other',
        status: 'cancelled',
        cancellationRequestedAt: new Date(NOW.getTime() - HOUR),
      },
    ]);
    mocks.findClass.mockImplementation(async (id: string) =>
      id === 'cls-pottery'
        ? {
            id,
            name: 'Wheel Pottery',
            // Sat Dec 5 2026, 10:00 AM Eastern.
            sessions: [{ dateTime: new Date('2026-12-05T15:00:00Z') }],
          }
        : undefined
    );

    const { items } = await getInbox();

    expect(mocks.findWithCancellationRequestSince).toHaveBeenCalledWith(
      new Date(NOW.getTime() - 90 * 86_400_000)
    );
    expect(mocks.findClass.mock.calls.map(([id]) => id)).toEqual(['cls-pottery']);
    expect(items.filter((i) => i.kind === 'cancellation-request')).toEqual([
      expect.objectContaining({
        key: `cancellation-request:reg-ask:${NOW.getTime() - HOUR}`,
        title: 'Wheel Pottery',
        detail:
          'Asked to cancel before the free cancellation date (Sat, Nov 21 at 10:00 AM) · Test Student · MS-ABC234',
        href: '/classes/cls-pottery/roster',
        actionLabel: 'Cancel & refund',
      }),
    ]);
  });

  it('lists an instructor who is ready to be paid', async () => {
    mocks.loadInstructorPayoutsDue.mockResolvedValue([
      {
        instructorId: 'inst-1',
        instructorName: 'Fern Alder',
        owedCents: 39000,
        classNames: ['Evergreen Wreaths'],
        firstSessionAt: NOW,
        lastSessionAt: NOW,
      },
    ]);
    const { items } = await getInbox();
    expect(mocks.loadInstructorPayoutsDue).toHaveBeenCalledWith(NOW);
    expect(items.filter((i) => i.kind === 'instructor-payout')).toEqual([
      expect.objectContaining({ title: 'Fern Alder', href: '/payouts?tab=classes' }),
    ]);
  });

  it('is empty when nothing needs doing', async () => {
    mocks.collectNeedsAttention.mockResolvedValue({
      groups: [],
      students: [],
      lessons: [],
      charges: [],
    });
    mocks.findInquiries.mockResolvedValue([]);
    mocks.findMembers.mockResolvedValue([]);
    mocks.findAgreements.mockResolvedValue([]);
    expect(await getInbox()).toEqual({ items: [], done: [] });
    expect(mocks.findClass).not.toHaveBeenCalled();
  });
});

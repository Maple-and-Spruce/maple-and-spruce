/**
 * Get Inbox (#235)
 *
 * The admin Home dashboard's Inbox: one studio-wide list of things to do,
 * built server-side in one call so the Home page does not add a cold start
 * per kind. It is a route on the lessons router because the Home page
 * already calls `lessons/getStudioDay`, so both land on the same warm
 * instance, and most of what it reads is lesson data.
 *
 * What gets in, and when it leaves, is decided by `buildInboxItems` in the
 * domain library; this only reads. Needs-attention is shared with the
 * `getNeedsAttention` function (`collectNeedsAttention`), whose students,
 * lessons and charges are reused for failed charges rather than read twice.
 *
 * Customer notes are read as every registration of the last month (classes
 * and Music Together), filtered by the builder to those with a note.
 *
 * Dismissals are read for exactly the keys just built, so "Mark done" holds for
 * everyone at the studio. Done and self-cleared items come back in `done`.
 */
import {
  AgreementRequestRepository,
  ClassRepository,
  ClassWaitlistRepository,
  CraftClubMemberRepository,
  InboxDismissalRepository,
  InstructorRepository,
  LessonInquiryRepository,
  MusicTogetherRegistrationRepository,
  MusicTogetherSectionRepository,
  RegistrationRepository,
  SyncConflictRepository,
  WorkShiftRepository,
} from '@maple/firebase/database';
import { loadWaitlistFollowUps } from '@maple/firebase/maple-functions/class-waitlist';
import { collectNeedsAttention } from '@maple/firebase/maple-functions/get-needs-attention';
import { loadInstructorPayoutsDue } from '@maple/firebase/maple-functions/payouts';
import {
  buildInboxItems,
  cancellationAnchor,
  freeCancellationDeadline,
  hasOpenCancellationRequest,
  hasOpenPartialRefund,
  hasOpenRefundReview,
  INBOX_NOTE_LOOKBACK_DAYS,
  INBOX_REFUND_LOOKBACK_DAYS,
  calendarSeatChecks,
  classesForMinimumCheck,
  instructorsNotReadyToTeach,
  sortOutInbox,
  type InboxClass,
} from '@maple/ts/domain';
import type { GetInboxResponse } from '@maple/ts/firebase/api-types';

/** Each student's next non-cancelled lesson at or after `now`. */
function nextLessonByStudent(
  lessons: ReadonlyArray<{ studentId: string; scheduledAt: Date; status: string }>,
  now: Date
): Map<string, Date> {
  const next = new Map<string, Date>();
  for (const lesson of lessons) {
    if (lesson.status === 'cancelled') continue;
    if (lesson.scheduledAt.getTime() < now.getTime()) continue;
    const seen = next.get(lesson.studentId);
    if (!seen || lesson.scheduledAt < seen) {
      next.set(lesson.studentId, lesson.scheduledAt);
    }
  }
  return next;
}

export async function getInbox(): Promise<GetInboxResponse> {
  const now = new Date();

  const [
    scan,
    inquiries,
    craftClubMembers,
    pendingAgreements,
    syncConflicts,
    openWorkShifts,
    activeInstructors,
    upcomingClasses,
    refundedRegistrations,
    flaggedRefunds,
    recentRegistrations,
    recentMusicTogetherRegistrations,
    requestedCancellations,
    waitlistFollowUps,
    instructorPayoutsDue,
    waitlistCountsByClass,
  ] = await Promise.all([
    // The whole studio: the inbox is admin-only.
    collectNeedsAttention(undefined, now),
    LessonInquiryRepository.findAll({ status: 'new' }),
    CraftClubMemberRepository.findAll(),
    AgreementRequestRepository.findAll({ status: 'pending' }),
    SyncConflictRepository.findPending(),
    WorkShiftRepository.findOpen(),
    // Contractor readiness is admin-only, which the inbox is.
    InstructorRepository.findAll({ status: 'active' }),
    ClassRepository.findAll({ upcoming: true }),
    // Refunds are rare, so every registration with one is a small read;
    // the builder keeps the open partial ones from the last 90 days.
    RegistrationRepository.findWithRefunds(),
    // Square refunds on a shared (POS) sale, flagged for someone to check.
    RegistrationRepository.findWithRefundReviewSince(
      new Date(now.getTime() - INBOX_REFUND_LOOKBACK_DAYS * 86_400_000)
    ),
    // Customer notes: the last month of registrations, kept below if noted.
    RegistrationRepository.findCreatedSince(
      new Date(now.getTime() - INBOX_NOTE_LOOKBACK_DAYS * 86_400_000)
    ),
    MusicTogetherRegistrationRepository.findCreatedSince(
      new Date(now.getTime() - INBOX_NOTE_LOOKBACK_DAYS * 86_400_000)
    ),
    // Asked to cancel on the website's cancel page; rare, refund lookback.
    RegistrationRepository.findWithCancellationRequestSince(
      new Date(now.getTime() - INBOX_REFUND_LOOKBACK_DAYS * 86_400_000)
    ),
    loadWaitlistFollowUps(now),
    // Pay is finance, admin-only like the inbox itself. Contractors only, so
    // the owner's own classes cost no reads.
    loadInstructorPayoutsDue(now),
    ClassWaitlistRepository.countsByClass(),
  ]);
  const partialRefunds = refundedRegistrations.filter(hasOpenPartialRefund);
  const refundReviews = flaggedRefunds.filter(hasOpenRefundReview);
  const notedRegistrations = recentRegistrations.filter((r) => r.notes?.trim());
  const notedMusicTogetherRegistrations = recentMusicTogetherRegistrations.filter(
    (r) => r.accommodations?.trim()
  );
  const openCancellations = requestedCancellations.filter(
    hasOpenCancellationRequest
  );

  // Only the classes a pending request, a refund or a note names.
  const classIds = [
    ...new Set(
      [
        ...pendingAgreements.map((r) => r.classId),
        ...partialRefunds.map((r) => r.classId),
        ...refundReviews.map((r) => r.classId),
        ...notedRegistrations.map((r) => r.classId),
        ...openCancellations.map((r) => r.classId),
      ].filter((id): id is string => Boolean(id))
    ),
  ];
  const classes: InboxClass[] = (
    await Promise.all(classIds.map((id) => ClassRepository.findById(id)))
  ).filter((c): c is NonNullable<typeof c> => c !== undefined);
  const classById = new Map(classes.map((c) => [c.id, c]));
  const cancellationRequests = openCancellations.map((r) => {
    const cls = classById.get(r.classId);
    const anchor = cls && cancellationAnchor(cls.sessions, r.slotStart);
    return {
      ...r,
      freeCancellationUntil: anchor ? freeCancellationDeadline(anchor) : undefined,
    };
  });

  const sectionIds = [
    ...new Set(notedMusicTogetherRegistrations.map((r) => r.sectionId)),
  ];
  const sections = await Promise.all(
    sectionIds.map((id) => MusicTogetherSectionRepository.findById(id))
  );
  const sectionNames = new Map(
    sections
      .filter((s): s is NonNullable<typeof s> => s !== undefined)
      .map((s) => [s.id, s.name])
  );

  // Seats only for the few classes inside the under-minimum window.
  const minimumClasses = classesForMinimumCheck(upcomingClasses, now);
  const seatCounts = await Promise.all(
    minimumClasses.map((c) =>
      RegistrationRepository.countByClassId(c.id, ['confirmed'])
    )
  );
  const confirmedSeats = new Map(
    minimumClasses.map((c, i) => [c.id, seatCounts[i]])
  );

  // Seats for the classes that may be slow, or full with people waiting.
  const waitlistCounts = new Map(Object.entries(waitlistCountsByClass));
  const toCount = calendarSeatChecks(upcomingClasses, waitlistCounts, now);
  const held = await Promise.all(
    toCount.map((c) => RegistrationRepository.countByClassId(c.id))
  );

  const items = buildInboxItems({
    now,
    inquiries,
    charges: scan.charges,
    studentNames: new Map(scan.students.map((s) => [s.id, s.name])),
    nextLessonAt: nextLessonByStudent(scan.lessons, now),
    craftClubMembers,
    agreementRequests: pendingAgreements,
    classes,
    needsAttention: scan.groups,
    syncConflicts,
    openWorkShifts,
    refundedRegistrations: partialRefunds,
    refundReviews,
    cancellationRequests,
    instructorsNotReady: instructorsNotReadyToTeach(
      activeInstructors,
      upcomingClasses,
      now
    ),
    minimumClasses,
    confirmedSeats,
    notedRegistrations,
    notedMusicTogetherRegistrations,
    sectionNames,
    waitlistFollowUps,
    instructorPayoutsDue,
    calendarClasses: upcomingClasses,
    heldSeats: new Map(toCount.map((c, i) => [c.id, held[i]])),
    waitlistCounts,
  });

  const dismissals = await InboxDismissalRepository.findByKeys(
    items.map((item) => item.key)
  );
  return sortOutInbox(items, dismissals, now);
}

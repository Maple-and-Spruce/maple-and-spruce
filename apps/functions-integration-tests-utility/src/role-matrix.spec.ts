/**
 * Role access matrix — integration proof of the scoped-roles enforcement
 * (epic #49, re-scope legacy #615).
 *
 * Table-driven: each case is (caller role, function, expected status), so
 * this spec IS the access matrix. Samples 2-4 representative functions
 * per group rather than every callable — the requiringRole change is
 * uniform, and the callable-coverage analyzer (legacy #620) will guarantee no
 * endpoint is left undeclared.
 *
 * Callers are seeded directly into Firestore (admins/{uid} and
 * userRoles/{uid}) — the grant/revoke round trip is covered in
 * utility-functions.spec.ts.
 */
import {
  createTestUser,
  clearAuthEmulator,
  clearFirestoreEmulator,
  setFirestoreDoc,
  callFunction,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';

type CallerKey = 'admin' | 'stephanie' | 'nathan' | 'noRole';

interface MatrixCase {
  /** Which seeded user makes the call */
  as: CallerKey;
  functionName: string;
  data?: Record<string, unknown>;
  /** 200 = allowed; 403 = forbidden by the role check */
  expect: 200 | 403;
}

const ROOM_SCHEDULE_REQ = {
  room: 'spruce',
  start: '2026-07-01T00:00:00.000Z',
  end: '2026-07-31T00:00:00.000Z',
};

const CASES: MatrixCase[] = [
  // ── Stephanie: mt-teacher ─────────────────────────────────────────
  { as: 'stephanie', functionName: 'musicTogether/getMusicTogetherSections', expect: 200 },
  { as: 'stephanie', functionName: 'musicTogether/getMusicTogetherSemesters', expect: 200 },
  { as: 'stephanie', functionName: 'musicTogether/getMusicTogetherInterest', expect: 200 },
  { as: 'stephanie', functionName: 'calendar/getCalendarEvents', expect: 200 },
  {
    as: 'stephanie',
    functionName: 'calendar/getRoomSchedule',
    data: ROOM_SCHEDULE_REQ,
    expect: 200,
  },
  // Everyone books rooms, so everyone reads them; only admins change them.
  { as: 'stephanie', functionName: 'calendar/getRooms', expect: 200 },
  { as: 'stephanie', functionName: 'calendar/createRoom', data: { name: 'X' }, expect: 403 },
  { as: 'stephanie', functionName: 'products/getProducts', expect: 403 },
  { as: 'stephanie', functionName: 'classes/getClasses', expect: 403 },
  { as: 'stephanie', functionName: 'registrations/getRegistrations', expect: 403 },
  { as: 'stephanie', functionName: 'people/getStudents', expect: 403 },
  // getStudent (singular) was auth-only until legacy #620; now admin + lesson-teacher.
  { as: 'stephanie', functionName: 'people/getStudent', expect: 403 },
  // Student mutations are now [Admin, LessonTeacher] (#49) — mt-teacher denied.
  { as: 'stephanie', functionName: 'people/createStudent', expect: 403 },
  { as: 'stephanie', functionName: 'settings/getInstruments', expect: 403 },
  {
    as: 'stephanie',
    functionName: 'settings/getBusinessPaymentConfig',
    expect: 403,
  },
  { as: 'stephanie', functionName: 'people/updateStudent', expect: 403 },
  { as: 'stephanie', functionName: 'lessons/getLessons', expect: 403 },
  { as: 'stephanie', functionName: 'lessons/getStudioDay', expect: 403 },
  { as: 'stephanie', functionName: 'lessons/getInbox', expect: 403 },
  { as: 'stephanie', functionName: 'classWaitlist/getWaitlistFollowUps', expect: 403 },
  { as: 'stephanie', functionName: 'people/listUsers', expect: 403 },
  { as: 'stephanie', functionName: 'instructors/getInstructors', expect: 403 },
  { as: 'stephanie', functionName: 'classes/createClass', expect: 403 },
  { as: 'stephanie', functionName: 'syncConflicts/getSyncConflictSummary', expect: 403 },
  // Music Together discounts are hers to run (legacy #791) — the function is open to
  // her, and per-program authorization inside it keeps her off class codes
  // (proved in the discount suite).
  { as: 'stephanie', functionName: 'discounts/getDiscounts', expect: 200 },

  // ── Nathan: clerk + lesson-teacher (multi-role union) ─────────────
  { as: 'nathan', functionName: 'products/getProducts', expect: 200 },
  { as: 'nathan', functionName: 'products/getCategories', expect: 200 },
  { as: 'nathan', functionName: 'products/getSales', expect: 200 },
  { as: 'nathan', functionName: 'classes/getClasses', expect: 200 },
  { as: 'nathan', functionName: 'registrations/getRegistrations', expect: 200 },
  { as: 'nathan', functionName: 'classWaitlist/getClassWaitlistCounts', expect: 200 },
  { as: 'nathan', functionName: 'classWaitlist/getWaitlistFollowUps', expect: 200 },
  // Marketing email to customers: admin only.
  {
    as: 'nathan',
    functionName: 'classWaitlist/sendWaitlistFollowUp',
    data: { categoryId: 'irrelevant', emails: ['robin@example.com'] },
    expect: 403,
  },
  { as: 'nathan', functionName: 'lessons/getLessons', expect: 200 },
  // Every teacher's day (#235) is the studio's view: a lesson teacher who is
  // also a clerk still sees only their own (getMyDayLessons).
  { as: 'nathan', functionName: 'lessons/getStudioDay', expect: 403 },
  // The Home inbox (#235) is studio-wide money and leads: admin only.
  { as: 'nathan', functionName: 'lessons/getInbox', expect: 403 },
  {
    as: 'nathan',
    functionName: 'lessons/dismissInboxItem',
    data: { key: 'lesson-inquiry:role-matrix' },
    expect: 403,
  },
  {
    as: 'nathan',
    functionName: 'lessons/restoreInboxItem',
    data: { key: 'lesson-inquiry:role-matrix' },
    expect: 403,
  },
  { as: 'nathan', functionName: 'people/getStudents', expect: 200 },
  { as: 'nathan', functionName: 'invoices/getInvoices', expect: 200 },
  { as: 'nathan', functionName: 'calendar/getCalendarEvents', expect: 200 },
  { as: 'nathan', functionName: 'calendar/getRooms', expect: 200 },
  {
    as: 'nathan',
    functionName: 'calendar/updateRoom',
    data: { id: 'spruce', name: 'X' },
    expect: 403,
  },
  { as: 'nathan', functionName: 'musicTogether/getMusicTogetherSections', expect: 403 },
  { as: 'nathan', functionName: 'musicTogether/getMusicTogetherRoster', expect: 403 },
  // Waiving an installment forgives money on Stephanie's Square account —
  // [Admin, MtTeacher] only, never the clerk/lesson-teacher union (legacy #791).
  {
    as: 'nathan',
    functionName: 'musicTogether/waiveMusicTogetherInstallment',
    data: { chargeId: 'irrelevant' },
    expect: 403,
  },
  { as: 'nathan', functionName: 'classes/createClass', expect: 403 },
  { as: 'nathan', functionName: 'classes/updateClass', expect: 403 },
  { as: 'nathan', functionName: 'classes/getClassMonthPlans', expect: 403 },
  {
    as: 'nathan',
    functionName: 'classes/setClassMonthPlan',
    data: { month: '2027-02' },
    expect: 403,
  },
  // Artists moved onto a domain router (ADR-029). The gate is declared per
  // route, so the matrix has to name routes — a router whose dispatch ran
  // before its gates would show up right here.
  { as: 'nathan', functionName: 'artists/getArtists', expect: 403 },
  // getArtist (singular) was auth-only until legacy #620; now admin-only like getArtists.
  { as: 'nathan', functionName: 'artists/getArtist', expect: 403 },
  { as: 'nathan', functionName: 'artists/deleteArtist', expect: 403 },
  // Instructors moved onto a domain router too (#64). A lesson teacher reads
  // colleagues (contractor readiness stripped) but changes nothing.
  { as: 'nathan', functionName: 'instructors/getInstructors', expect: 200 },
  { as: 'nathan', functionName: 'instructors/createInstructor', expect: 403 },
  {
    as: 'nathan',
    functionName: 'instructors/updateInstructor',
    data: { id: 'irrelevant' },
    expect: 403,
  },
  {
    as: 'nathan',
    functionName: 'instructors/deleteInstructor',
    data: { id: 'irrelevant' },
    expect: 403,
  },
  { as: 'nathan', functionName: 'instructors/uploadInstructorImage', expect: 403 },
  // The instruments list (#161): a teacher adds students, so reads it; only
  // an admin changes it.
  { as: 'nathan', functionName: 'settings/getInstruments', expect: 200 },
  {
    as: 'nathan',
    functionName: 'settings/saveInstruments',
    data: { instruments: [{ key: 'violin', label: 'Violin' }] },
    expect: 403,
  },
  // The singleton app-config routes (#156) stay admin-only on the settings
  // router. Nathan teaches lessons and reads the instruments list next door,
  // so he is the caller a too-wide gate would let in. Updates carry a valid
  // payload so a 403 can only come from the gate.
  { as: 'nathan', functionName: 'settings/getLessonRatesConfig', expect: 403 },
  {
    as: 'nathan',
    functionName: 'settings/updateLessonRatesConfig',
    data: { rateByLength: { '30-min-full': 4000 } },
    expect: 403,
  },
  {
    as: 'nathan',
    functionName: 'settings/getBusinessPaymentConfig',
    expect: 403,
  },
  {
    as: 'nathan',
    functionName: 'settings/updateBusinessPaymentConfig',
    data: { venmoHandle: 'Test-Studio' },
    expect: 403,
  },
  { as: 'nathan', functionName: 'settings/getPosLessonConfig', expect: 403 },
  {
    as: 'nathan',
    functionName: 'settings/updatePosLessonConfig',
    data: { lessonCatalogObjectIds: ['TEST_ITEM'] },
    expect: 403,
  },
  // Class-instructor statements are finance: admin-only on every route. The
  // clerk/lesson-teacher union must not reach instructor pay, and a lesson
  // teacher must not read another instructor's statement.
  { as: 'nathan', functionName: 'payouts/previewClassInstructorPayouts', data: { month: '2026-10' }, expect: 403 },
  { as: 'nathan', functionName: 'payouts/getClassInstructorStatements', expect: 403 },
  { as: 'nathan', functionName: 'payouts/getClassInstructorStatement', data: { id: 'irrelevant' }, expect: 403 },
  {
    as: 'nathan',
    functionName: 'payouts/generateClassInstructorStatement',
    data: { instructorId: 'irrelevant', month: '2026-01' },
    expect: 403,
  },
  {
    as: 'nathan',
    functionName: 'payouts/markClassInstructorStatementPaid',
    data: { id: 'irrelevant', paidOn: '2026-01-05', paymentMethod: 'payroll' },
    expect: 403,
  },
  {
    as: 'nathan',
    functionName: 'payouts/recordClassInstructorPayment',
    data: {
      requestId: 'request-0000-0000-0001',
      instructorId: 'irrelevant',
      expectedTotalCents: 100,
      paidOn: '2026-01-05',
      paymentMethod: 'payroll',
    },
    expect: 403,
  },
  { as: 'nathan', functionName: 'payouts/voidClassInstructorStatement', data: { id: 'irrelevant' }, expect: 403 },
  // Artist consignment payouts and the lesson-teacher report moved onto the
  // same router; a lesson teacher must not read what other teachers are owed.
  { as: 'nathan', functionName: 'payouts/getArtistPayouts', expect: 403 },
  // Agreements moved onto a router (#66), admin-only on every route. Signed
  // agreements hold signatures and guardian details, so the clerk/teacher
  // union must not read them.
  { as: 'nathan', functionName: 'agreements/getAgreementTemplates', expect: 403 },
  { as: 'nathan', functionName: 'agreements/getSignedAgreements', expect: 403 },
  {
    as: 'nathan',
    functionName: 'agreements/sendAgreementRequest',
    data: { templateId: 'irrelevant', signerEmail: 'a@example.com', signerName: 'A' },
    expect: 403,
  },
  {
    as: 'nathan',
    functionName: 'payouts/generateArtistPayout',
    data: { artistId: 'irrelevant', periodStart: '2026-01-01', periodEnd: '2026-01-31' },
    expect: 403,
  },
  {
    as: 'nathan',
    functionName: 'payouts/markArtistPayoutPaid',
    data: { payoutId: 'irrelevant', paymentMethod: 'check' },
    expect: 403,
  },
  {
    as: 'nathan',
    functionName: 'payouts/getTeacherPayouts',
    data: { from: '2026-01-01T00:00:00Z', to: '2026-01-31T23:59:59Z' },
    expect: 403,
  },
  { as: 'nathan', functionName: 'people/listUsers', expect: 403 },
  { as: 'nathan', functionName: 'people/grantRole', expect: 403 },
  // Promoting or demoting an admin had no integration coverage before the
  // people router (#65). Nathan holds two scoped roles and is the caller a
  // too-wide gate would let in; the payloads are valid, so a 403 can only
  // come from the gate.
  { as: 'nathan', functionName: 'people/grantAdminRole', data: { uid: 'irrelevant' }, expect: 403 },
  { as: 'nathan', functionName: 'people/revokeAdminRole', data: { uid: 'irrelevant' }, expect: 403 },
  {
    as: 'nathan',
    functionName: 'people/revokeRole',
    data: { uid: 'irrelevant', role: 'clerk' },
    expect: 403,
  },
  { as: 'stephanie', functionName: 'people/grantAdminRole', data: { uid: 'irrelevant' }, expect: 403 },
  // Taking lesson payments moved onto the lessonPayments router (#67). Two of
  // these routes move money, and Nathan (lesson teacher + clerk) is exactly the
  // caller a too-wide gate would let in. Payloads are valid, and the billing run
  // is a dry run, so a 403 can only come from the gate and nothing is charged.
  {
    as: 'nathan',
    functionName: 'lessonPayments/chargeLessonsNow',
    data: { studentId: 'irrelevant', lessonCount: 1 },
    expect: 403,
  },
  {
    as: 'nathan',
    functionName: 'lessonPayments/triggerLessonBilling',
    data: { dryRun: true },
    expect: 403,
  },
  { as: 'nathan', functionName: 'lessonPayments/getSquareCardCandidates', expect: 403 },
  {
    as: 'nathan',
    functionName: 'lessonPayments/updateStudentSquareCard',
    data: { studentId: 'irrelevant', squareCardId: 'irrelevant' },
    expect: 403,
  },
  // Widening getDiscounts to mt-teacher must not leak it to the
  // clerk/lesson-teacher union.
  { as: 'nathan', functionName: 'discounts/getDiscounts', expect: 403 },
  {
    as: 'nathan',
    functionName: 'discounts/createDiscount',
    data: { code: 'NOPE', type: 'percent', percent: 10, program: 'classes' },
    expect: 403,
  },

  // ── Admin: unchanged, everything passes (spot checks per group) ───
  { as: 'admin', functionName: 'musicTogether/getMusicTogetherSections', expect: 200 },
  { as: 'admin', functionName: 'products/getProducts', expect: 200 },
  { as: 'admin', functionName: 'agreements/getAgreementTemplates', expect: 200 },
  { as: 'admin', functionName: 'lessons/getLessons', expect: 200 },
  { as: 'admin', functionName: 'lessons/getStudioDay', expect: 200 },
  { as: 'admin', functionName: 'classes/getClassMonthPlans', expect: 200 },
  {
    as: 'admin',
    functionName: 'classes/setClassMonthPlan',
    data: { month: '2027-02', settled: true },
    expect: 200,
  },
  { as: 'admin', functionName: 'lessons/getInbox', expect: 200 },
  {
    as: 'admin',
    functionName: 'lessons/dismissInboxItem',
    data: { key: 'lesson-inquiry:role-matrix' },
    expect: 200,
  },
  {
    as: 'admin',
    functionName: 'lessons/restoreInboxItem',
    data: { key: 'lesson-inquiry:role-matrix' },
    expect: 200,
  },
  { as: 'admin', functionName: 'calendar/getCalendarEvents', expect: 200 },
  { as: 'admin', functionName: 'people/listUsers', expect: 200 },
  { as: 'admin', functionName: 'artists/getArtists', expect: 200 },
  { as: 'admin', functionName: 'instructors/getInstructors', expect: 200 },
  { as: 'admin', functionName: 'settings/getInstruments', expect: 200 },
  { as: 'admin', functionName: 'settings/getLessonRatesConfig', expect: 200 },
  {
    as: 'admin',
    functionName: 'settings/getBusinessPaymentConfig',
    expect: 200,
  },
  { as: 'admin', functionName: 'settings/getPosLessonConfig', expect: 200 },
  { as: 'admin', functionName: 'payouts/getClassInstructorStatements', expect: 200 },

  // ── No roles at all: nothing opens ────────────────────────────────
  { as: 'noRole', functionName: 'calendar/getCalendarEvents', expect: 403 },
  { as: 'noRole', functionName: 'products/getProducts', expect: 403 },
  { as: 'noRole', functionName: 'musicTogether/getMusicTogetherSections', expect: 403 },
  { as: 'noRole', functionName: 'discounts/getDiscounts', expect: 403 },
  { as: 'noRole', functionName: 'settings/getInstruments', expect: 403 },
  { as: 'noRole', functionName: 'settings/getLessonRatesConfig', expect: 403 },
  { as: 'noRole', functionName: 'payouts/getClassInstructorStatements', expect: 403 },
  { as: 'stephanie', functionName: 'payouts/getClassInstructorStatements', expect: 403 },
  {
    as: 'noRole',
    functionName: 'musicTogether/waiveMusicTogetherInstallment',
    data: { chargeId: 'irrelevant' },
    expect: 403,
  },
];

describe('Role access matrix (scoped-roles enforcement)', () => {
  const users = {} as Record<CallerKey, TestUser>;

  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();

    users.admin = await createTestUser(
      'matrix-admin@test.maple',
      'test-password-123!'
    );
    users.stephanie = await createTestUser(
      'matrix-stephanie@test.maple',
      'test-password-123!'
    );
    users.nathan = await createTestUser(
      'matrix-nathan@test.maple',
      'test-password-123!'
    );
    users.noRole = await createTestUser(
      'matrix-norole@test.maple',
      'test-password-123!'
    );

    await setFirestoreDoc('admins', users.admin.uid, {
      userId: users.admin.uid,
      email: users.admin.email,
    });
    await setFirestoreDoc('userRoles', users.stephanie.uid, {
      roles: ['mt-teacher'],
      grantedBy: users.admin.uid,
    });
    await setFirestoreDoc('userRoles', users.nathan.uid, {
      roles: ['clerk', 'lesson-teacher'],
      grantedBy: users.admin.uid,
    });
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  it.each(CASES.map((c) => [c.as, c.functionName, c.expect, c] as const))(
    '%s -> %s expects %d',
    async (_as, _fn, _status, c) => {
      const result = await callFunction({
        functionName: c.functionName,
        idToken: users[c.as].idToken,
        data: c.data ?? {},
      });

      expect(result.status).toBe(c.expect);
    }
  );
});

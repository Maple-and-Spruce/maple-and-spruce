import {
  createTestUser,
  clearAuthEmulator,
  clearFirestoreEmulator,
  setFirestoreDoc,
  callFunction,
  TRIGGER_WAIT_TIMEOUT_MS,
  getFirestoreDoc,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import {
  ADMIN_USER,
  NON_ADMIN_USER,
} from '@maple/firebase/integration-test-utils';
import type {
  CreateStudentRequest,
  CreateStudentResponse,
  CreateLessonRequest,
  CreateLessonResponse,
  CreateLessonSeriesRequest,
  CreateLessonSeriesResponse,
  GetLessonsRequest,
  GetLessonsResponse,
  GetRoomScheduleRequest,
  GetRoomScheduleResponse,
  UpdateLessonRequest,
  UpdateLessonResponse,
  DeleteLessonRequest,
  DeleteLessonResponse,
  GetInvoicesRequest,
  GetInvoicesResponse,
  CreateInvoiceRequest,
  CreateInvoiceResponse,
  RecordInvoicePaymentRequest,
  RecordInvoicePaymentResponse,
  UpdateInvoiceRequest,
  GetNeedsAttentionRequest,
  GetNeedsAttentionResponse,
  GetHopeQueueRequest,
  GetHopeQueueResponse,
  RecordHopeSubmissionsRequest,
  UpdateStudentRequest,
  SaveHopeProductRequest,
  SaveHopeOrderRequest,
  SaveHopeOrderResponse,
  SaveHopeProductResponse,
  GetHopeProductsRequest,
  GetHopeProductsResponse,
  RecordHopeSubmissionsResponse,
  CreateLessonBlockRequest,
  CreateLessonBlockResponse,
  GetLessonBlocksRequest,
  GetLessonBlocksResponse,
  UpdateLessonBlockRequest,
  UpdateLessonBlockResponse,
  DeleteLessonBlockRequest,
  DeleteLessonBlockResponse,
} from '@maple/ts/firebase/api-types';

/**
 * Wait for the onLessonWrite trigger to process. Firestore triggers in the
 * emulator are async — there's a brief delay between the write and the
 * trigger completing its work.
 */
function waitForTrigger(ms = 4000): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const TEACHER_ID = 'instructor-test-teacher';
const SUBSTITUTE_ID = 'instructor-test-sub';

/** Weekday (0=Sun..6=Sat) of an instant in the shop timezone — matches the
 *  server's lessonFitsBlock evaluation. */
function etWeekday(d: Date): number {
  const short = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: 'America/New_York',
  }).format(d);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(short);
}

/** Deterministic id of the seeded all-day catch-all block for a teacher on the
 *  weekday of `d` (see seedAllDayBlocks). Lets existing lesson fixtures satisfy
 *  the legacy #686 block-attribution requirement without reshaping every case. */
function blockFor(teacherId: string, d: Date): string {
  return `blk-${teacherId}-${etWeekday(d)}`;
}

/** Seed one all-day (00:00–24:00) block per weekday for a teacher, so any
 *  lesson time on any weekday can be attributed to a block. */
async function seedAllDayBlocks(teacherId: string): Promise<void> {
  for (let dow = 0; dow < 7; dow++) {
    await setFirestoreDoc('lessonBlocks', `blk-${teacherId}-${dow}`, {
      teacherId,
      dayOfWeek: dow,
      startMinutes: 0,
      endMinutes: 1440,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }
}

const SAMPLE_STUDENT: CreateStudentRequest = {
  name: 'Test Student',
  instrument: 'violin',
  isAdultStudent: false,
  primaryTeacherId: TEACHER_ID,
  isHopeScholarship: false,
  primaryContactName: 'Parent',
  primaryContactEmail: 'parent@test.com',
  status: 'active',
};

describe('Lesson Functions', () => {
  let adminUser: TestUser;
  let nonAdminUser: TestUser;
  let studentId: string;

  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();

    adminUser = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    nonAdminUser = await createTestUser(
      NON_ADMIN_USER.email,
      NON_ADMIN_USER.password,
    );

    await setFirestoreDoc('admins', adminUser.uid, {
      userId: adminUser.uid,
      email: adminUser.email,
    });

    // legacy #686: lessons must be attributed to a block. Seed all-day catch-all
    // blocks so the existing lesson fixtures below stay valid.
    await seedAllDayBlocks(TEACHER_ID);
    await seedAllDayBlocks(SUBSTITUTE_ID);

    // Seed one student so lessons have a real FK target
    const studentResult = await callFunction<
      CreateStudentRequest,
      CreateStudentResponse
    >({
      functionName: 'people/createStudent',
      data: SAMPLE_STUDENT,
      idToken: adminUser.idToken,
    });
    studentId = studentResult.data!.student.id;
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  describe('Auth guard', () => {
    it('rejects unauthenticated requests to createLesson', async () => {
      const result = await callFunction<CreateLessonRequest>({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: TEACHER_ID,
          scheduledAt: new Date('2026-05-01T15:00:00Z'),
          durationMinutes: 30,
          status: 'scheduled',
        },
      });
      expect(result.status).toBe(401);
    });

    it('rejects non-admin createLessonSeries', async () => {
      const result = await callFunction<CreateLessonSeriesRequest>({
        functionName: 'lessons/createLessonSeries',
        data: {
          studentId,
          teacherId: TEACHER_ID,
          durationMinutes: 30,
          scheduledAts: [new Date('2026-05-01T15:00:00Z')],
        },
        idToken: nonAdminUser.idToken,
      });
      expect([403, 500]).toContain(result.status);
    });

    it('rejects non-admin updateLesson and deleteLesson', async () => {
      const upd = await callFunction<UpdateLessonRequest>({
        functionName: 'lessons/updateLesson',
        data: { id: 'any', notes: 'sub' },
        idToken: nonAdminUser.idToken,
      });
      expect([403, 500]).toContain(upd.status);

      const del = await callFunction<DeleteLessonRequest>({
        functionName: 'lessons/deleteLesson',
        data: { id: 'any' },
        idToken: nonAdminUser.idToken,
      });
      expect([403, 500]).toContain(del.status);
    });
  });

  describe('Lesson-teacher ownership (#49 phase 2)', () => {
    // A lesson teacher = a portal user linked to an instructor record via
    // instructor.uid, with the lesson-teacher role. They may manage only
    // lessons whose teacherId is their linked instructor.
    const OWN_INSTRUCTOR_ID = 'instructor-owned-by-teacher';
    let teacherUser: TestUser;
    let unlinkedTeacher: TestUser;
    let ownLessonId: string;
    let othersLessonId: string;

    beforeAll(async () => {
      teacherUser = await createTestUser(
        'lesson-owner@test.maple',
        'test-password-123!',
      );
      unlinkedTeacher = await createTestUser(
        'lesson-unlinked@test.maple',
        'test-password-123!',
      );
      // Both hold the lesson-teacher role...
      await setFirestoreDoc('userRoles', teacherUser.uid, {
        roles: ['lesson-teacher'],
      });
      await setFirestoreDoc('userRoles', unlinkedTeacher.uid, {
        roles: ['lesson-teacher'],
      });
      // ...but only teacherUser is linked to an instructor record.
      await setFirestoreDoc('instructors', OWN_INSTRUCTOR_ID, {
        uid: teacherUser.uid,
        name: 'Owning Teacher',
        email: 'owning-teacher@test.maple',
        status: 'active',
      });
      await seedAllDayBlocks(OWN_INSTRUCTOR_ID);

      // A lesson taught by TEACHER_ID (NOT the linked teacher) — created by admin.
      const othersAt = new Date('2026-06-01T15:00:00Z');
      const others = await callFunction<
        CreateLessonRequest,
        CreateLessonResponse
      >({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: TEACHER_ID,
          scheduledAt: othersAt,
          durationMinutes: 30,
          status: 'scheduled',
          blockId: blockFor(TEACHER_ID, othersAt),
        },
        idToken: adminUser.idToken,
      });
      othersLessonId = others.data!.lesson.id;
    });

    it('recordInvoicePayment (legacy #631): teacher records on their own lesson, denied on others', async () => {
      // A lesson the linked teacher teaches + an invoice referencing it.
      const ownLesson = await callFunction<
        CreateLessonRequest,
        CreateLessonResponse
      >({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: OWN_INSTRUCTOR_ID,
          scheduledAt: new Date('2026-08-05T15:00:00Z'),
          durationMinutes: 30,
          status: 'scheduled',
          blockId: blockFor(
            OWN_INSTRUCTOR_ID,
            new Date('2026-08-05T15:00:00Z'),
          ),
        },
        idToken: adminUser.idToken,
      });
      const lessonId = ownLesson.data!.lesson.id;

      const created = await callFunction<
        CreateInvoiceRequest,
        CreateInvoiceResponse
      >({
        functionName: 'invoices/createInvoice',
        data: {
          studentId,
          status: 'sent',
          lineItems: [
            {
              id: 'l1',
              description: 'Lesson',
              lessonId,
              quantity: 1,
              unitAmountCents: 4000,
              subtotalCents: 4000,
            },
          ],
        },
        idToken: adminUser.idToken,
      });
      const invoiceId = created.data!.invoice.id;

      // The unlinked lesson-teacher (no instructor) is denied.
      const deniedUnlinked = await callFunction<RecordInvoicePaymentRequest>({
        functionName: 'invoices/recordInvoicePayment',
        data: { id: invoiceId, source: 'venmo-manual' },
        idToken: unlinkedTeacher.idToken,
      });
      expect([403, 500]).toContain(deniedUnlinked.status);

      // The teacher who teaches the lesson may record the payment.
      const allowed = await callFunction<
        RecordInvoicePaymentRequest,
        RecordInvoicePaymentResponse
      >({
        functionName: 'invoices/recordInvoicePayment',
        data: { id: invoiceId, source: 'venmo-manual' },
        idToken: teacherUser.idToken,
      });
      expect(allowed.status).toBe(200);
      expect(allowed.data!.invoice.status).toBe('paid');
      expect(allowed.data!.invoice.paymentRecord?.source).toBe('venmo-manual');
    });

    it('lets a linked lesson teacher create a lesson they teach', async () => {
      const result = await callFunction<
        CreateLessonRequest,
        CreateLessonResponse
      >({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: OWN_INSTRUCTOR_ID,
          scheduledAt: new Date('2026-06-02T15:00:00Z'),
          durationMinutes: 30,
          status: 'scheduled',
          blockId: blockFor(
            OWN_INSTRUCTOR_ID,
            new Date('2026-06-02T15:00:00Z'),
          ),
        },
        idToken: teacherUser.idToken,
      });
      expect(result.status).toBe(200);
      ownLessonId = result.data!.lesson.id;
    });

    it('denies creating a lesson assigned to a different teacher', async () => {
      const result = await callFunction<CreateLessonRequest>({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: TEACHER_ID,
          scheduledAt: new Date('2026-06-03T15:00:00Z'),
          durationMinutes: 30,
          status: 'scheduled',
        },
        idToken: teacherUser.idToken,
      });
      expect(result.status).toBe(403);
    });

    it('lets a linked lesson teacher update their own lesson', async () => {
      const result = await callFunction<
        UpdateLessonRequest,
        UpdateLessonResponse
      >({
        functionName: 'lessons/updateLesson',
        data: { id: ownLessonId, notes: 'practiced scales' },
        idToken: teacherUser.idToken,
      });
      expect(result.status).toBe(200);
      expect(result.data?.lesson.notes).toBe('practiced scales');
    });

    it("denies updating another teacher's lesson", async () => {
      const result = await callFunction<UpdateLessonRequest>({
        functionName: 'lessons/updateLesson',
        data: { id: othersLessonId, notes: 'not mine' },
        idToken: teacherUser.idToken,
      });
      expect(result.status).toBe(403);
    });

    it("denies deleting another teacher's lesson", async () => {
      const result = await callFunction<DeleteLessonRequest>({
        functionName: 'lessons/deleteLesson',
        data: { id: othersLessonId },
        idToken: teacherUser.idToken,
      });
      expect(result.status).toBe(403);
    });

    it('denies an unlinked lesson teacher (no instructor record) entirely', async () => {
      const result = await callFunction<CreateLessonRequest>({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: OWN_INSTRUCTOR_ID,
          scheduledAt: new Date('2026-06-04T15:00:00Z'),
          durationMinutes: 30,
          status: 'scheduled',
        },
        idToken: unlinkedTeacher.idToken,
      });
      expect(result.status).toBe(403);
    });

    it('admin can still manage any lesson', async () => {
      const result = await callFunction<
        UpdateLessonRequest,
        UpdateLessonResponse
      >({
        functionName: 'lessons/updateLesson',
        data: { id: ownLessonId, notes: 'admin override' },
        idToken: adminUser.idToken,
      });
      expect(result.status).toBe(200);
    });
  });

  describe('Single lesson CRUD', () => {
    let lessonId: string;

    it('creates a single first-lesson booking', async () => {
      const result = await callFunction<
        CreateLessonRequest,
        CreateLessonResponse
      >({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: TEACHER_ID,
          scheduledAt: new Date('2026-05-01T15:00:00Z'),
          durationMinutes: 30,
          status: 'scheduled',
          notes: 'First lesson',
          blockId: blockFor(TEACHER_ID, new Date('2026-05-01T15:00:00Z')),
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.lesson.studentId).toBe(studentId);
      expect(result.data?.lesson.teacherId).toBe(TEACHER_ID);
      expect(result.data?.lesson.durationMinutes).toBe(30);
      expect(result.data?.lesson.status).toBe('scheduled');
      expect(result.data?.lesson.seriesId).toBeUndefined();
      // Snapshot the student's primary teacher at create time (legacy #283 payout
      // attribution can't retroactively flip when Katie reassigns later).
      expect(result.data?.lesson.primaryTeacherAtCreateId).toBe(TEACHER_ID);
      lessonId = result.data!.lesson.id;
    });

    it('rejects createLesson for a non-existent student', async () => {
      const result = await callFunction<CreateLessonRequest>({
        functionName: 'lessons/createLesson',
        data: {
          studentId: 'nonexistent',
          teacherId: TEACHER_ID,
          scheduledAt: new Date('2026-05-01T15:00:00Z'),
          durationMinutes: 30,
          status: 'scheduled',
          blockId: blockFor(TEACHER_ID, new Date('2026-05-01T15:00:00Z')),
        },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });

    it('reschedules via updateLesson', async () => {
      const result = await callFunction<
        UpdateLessonRequest,
        UpdateLessonResponse
      >({
        functionName: 'lessons/updateLesson',
        data: {
          id: lessonId,
          scheduledAt: new Date('2026-05-02T16:00:00Z'),
          // Moves to a different weekday (Sat) — must re-attribute to that
          // day's block (legacy #686 enforces fit on reschedule).
          blockId: blockFor(TEACHER_ID, new Date('2026-05-02T16:00:00Z')),
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(new Date(result.data!.lesson.scheduledAt).toISOString()).toBe(
        '2026-05-02T16:00:00.000Z',
      );
    });

    it('assigns a substitute teacher via updateLesson', async () => {
      const result = await callFunction<
        UpdateLessonRequest,
        UpdateLessonResponse
      >({
        functionName: 'lessons/updateLesson',
        data: { id: lessonId, teacherId: SUBSTITUTE_ID },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.lesson.teacherId).toBe(SUBSTITUTE_ID);
    });

    it('cancels a lesson via status update', async () => {
      const result = await callFunction<
        UpdateLessonRequest,
        UpdateLessonResponse
      >({
        functionName: 'lessons/updateLesson',
        data: { id: lessonId, status: 'cancelled' },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.lesson.status).toBe('cancelled');
    });

    it('hard-deletes a lesson', async () => {
      const del = await callFunction<DeleteLessonRequest, DeleteLessonResponse>(
        {
          functionName: 'lessons/deleteLesson',
          data: { id: lessonId },
          idToken: adminUser.idToken,
        },
      );
      expect(del.status).toBe(200);
      expect(del.data?.success).toBe(true);
    });

    it('rejects validation with an invalid duration', async () => {
      const result = await callFunction<Partial<CreateLessonRequest>>({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: TEACHER_ID,
          scheduledAt: new Date('2026-05-01T15:00:00Z'),
          durationMinutes: 25,
          status: 'scheduled',
        },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });
  });

  describe('Recurring series', () => {
    let seriesId: string;
    let seriesLessonIds: string[];

    it('creates a series atomically and returns shared seriesId', async () => {
      // 17:00Z, clear of the ownership suite's 06-01 15:00Z lesson: the room
      // is checked, and a series with no room is checked as Spruce (#156).
      const scheduledAts = [
        new Date('2026-06-01T17:00:00Z'),
        new Date('2026-06-08T17:00:00Z'),
        new Date('2026-06-15T17:00:00Z'),
        new Date('2026-06-22T17:00:00Z'),
      ];

      const result = await callFunction<
        CreateLessonSeriesRequest,
        CreateLessonSeriesResponse
      >({
        functionName: 'lessons/createLessonSeries',
        data: {
          studentId,
          teacherId: TEACHER_ID,
          durationMinutes: 45,
          scheduledAts,
          notes: 'Summer series',
          // A weekly series shares one weekday, so one block covers all dates.
          blockId: blockFor(TEACHER_ID, scheduledAts[0]),
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.lessons.length).toBe(4);
      expect(result.data?.seriesId).toBeTruthy();
      seriesId = result.data!.seriesId;
      seriesLessonIds = result.data!.lessons.map((l) => l.id);

      // All share the same seriesId
      expect(result.data!.lessons.every((l) => l.seriesId === seriesId)).toBe(
        true,
      );
    });

    it('filters getLessons by seriesId', async () => {
      const result = await callFunction<GetLessonsRequest, GetLessonsResponse>({
        functionName: 'lessons/getLessons',
        data: { seriesId },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.lessons.length).toBe(4);
      expect(result.data!.lessons.every((l) => l.seriesId === seriesId)).toBe(
        true,
      );
    });

    it('allows cancelling one lesson in a series without affecting others', async () => {
      const cancelled = await callFunction<
        UpdateLessonRequest,
        UpdateLessonResponse
      >({
        functionName: 'lessons/updateLesson',
        data: { id: seriesLessonIds[1], status: 'cancelled' },
        idToken: adminUser.idToken,
      });
      expect(cancelled.status).toBe(200);

      const list = await callFunction<GetLessonsRequest, GetLessonsResponse>({
        functionName: 'lessons/getLessons',
        data: { seriesId },
        idToken: adminUser.idToken,
      });

      const cancelledCount = list.data!.lessons.filter(
        (l) => l.status === 'cancelled',
      ).length;
      const scheduledCount = list.data!.lessons.filter(
        (l) => l.status === 'scheduled',
      ).length;
      expect(cancelledCount).toBe(1);
      expect(scheduledCount).toBe(3);
    });

    it('rejects a series with an empty scheduledAts list', async () => {
      const result = await callFunction<Partial<CreateLessonSeriesRequest>>({
        functionName: 'lessons/createLessonSeries',
        data: {
          studentId,
          teacherId: TEACHER_ID,
          durationMinutes: 30,
          scheduledAts: [],
        },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });
  });

  describe('Filters', () => {
    it('filters by studentId', async () => {
      const result = await callFunction<GetLessonsRequest, GetLessonsResponse>({
        functionName: 'lessons/getLessons',
        data: { studentId },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data!.lessons.every((l) => l.studentId === studentId)).toBe(
        true,
      );
    });

    it('filters by status', async () => {
      const result = await callFunction<GetLessonsRequest, GetLessonsResponse>({
        functionName: 'lessons/getLessons',
        data: { status: 'cancelled' },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data!.lessons.every((l) => l.status === 'cancelled')).toBe(
        true,
      );
    });

    it('filters by date range', async () => {
      const result = await callFunction<GetLessonsRequest, GetLessonsResponse>({
        functionName: 'lessons/getLessons',
        data: {
          from: new Date('2026-06-05T00:00:00Z').toISOString(),
          to: new Date('2026-06-20T23:59:59Z').toISOString(),
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      for (const lesson of result.data!.lessons) {
        const t = new Date(lesson.scheduledAt).getTime();
        expect(t).toBeGreaterThanOrEqual(
          new Date('2026-06-05T00:00:00Z').getTime(),
        );
        expect(t).toBeLessThanOrEqual(
          new Date('2026-06-20T23:59:59Z').getTime(),
        );
      }
    });
  });

  describe('Room schedule derivation (onLessonWrite + getRoomSchedule)', () => {
    const SCHEDULED_AT = new Date('2026-07-01T15:00:00Z');
    const DAY_START = new Date('2026-07-01T00:00:00.000Z');
    const DAY_END = new Date('2026-07-02T00:00:00.000Z');
    let roomLessonId: string;

    async function getSpruceWindows() {
      const result = await callFunction<
        GetRoomScheduleRequest,
        GetRoomScheduleResponse
      >({
        functionName: 'calendar/getRoomSchedule',
        data: { room: 'spruce', start: DAY_START, end: DAY_END },
        idToken: adminUser.idToken,
      });
      expect(result.status).toBe(200);
      return result.data!.windows;
    }

    it('derives a private Spruce Room busy window when a lesson is scheduled', async () => {
      const created = await callFunction<
        CreateLessonRequest,
        CreateLessonResponse
      >({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: TEACHER_ID,
          scheduledAt: SCHEDULED_AT,
          durationMinutes: 30,
          status: 'scheduled',
          blockId: blockFor(TEACHER_ID, SCHEDULED_AT),
        },
        idToken: adminUser.idToken,
      });
      expect(created.status).toBe(200);
      roomLessonId = created.data!.lesson.id;

      await waitForTrigger();

      const windows = await getSpruceWindows();
      const window = windows.find(
        (w) => w.sourceRef === `lessons/${roomLessonId}`,
      );
      expect(window).toBeDefined();
      expect(window!.type).toBe('lesson');
      expect(new Date(window!.start).toISOString()).toBe(
        SCHEDULED_AT.toISOString(),
      );
      expect(new Date(window!.end).toISOString()).toBe(
        new Date(SCHEDULED_AT.getTime() + 30 * 60 * 1000).toISOString(),
      );
      // Sanitized: the room schedule must not expose the student
      expect(window!.title).toBe('Music Lesson');
    });

    it('rejects getRoomSchedule for non-admins and unknown rooms', async () => {
      const nonAdmin = await callFunction<GetRoomScheduleRequest>({
        functionName: 'calendar/getRoomSchedule',
        data: { room: 'spruce', start: DAY_START, end: DAY_END },
        idToken: nonAdminUser.idToken,
      });
      expect([403, 500]).toContain(nonAdmin.status);

      const badRoom = await callFunction<Partial<GetRoomScheduleRequest>>({
        functionName: 'calendar/getRoomSchedule',
        data: { room: 'attic' as never, start: DAY_START, end: DAY_END },
        idToken: adminUser.idToken,
      });
      expect(badRoom.status).not.toBe(200);
    });

    it('moves the busy window when the lesson is rescheduled', async () => {
      const newTime = new Date('2026-07-01T18:00:00Z');
      const updated = await callFunction<
        UpdateLessonRequest,
        UpdateLessonResponse
      >({
        functionName: 'lessons/updateLesson',
        data: { id: roomLessonId, scheduledAt: newTime },
        idToken: adminUser.idToken,
      });
      expect(updated.status).toBe(200);

      await waitForTrigger();

      const windows = await getSpruceWindows();
      const matching = windows.filter(
        (w) => w.sourceRef === `lessons/${roomLessonId}`,
      );
      // Still exactly one window (stable deterministic ID), at the new time
      expect(matching.length).toBe(1);
      expect(new Date(matching[0].start).toISOString()).toBe(
        newTime.toISOString(),
      );
    });

    it('frees the room when the lesson is cancelled', async () => {
      const cancelled = await callFunction<
        UpdateLessonRequest,
        UpdateLessonResponse
      >({
        functionName: 'lessons/updateLesson',
        data: { id: roomLessonId, status: 'cancelled' },
        idToken: adminUser.idToken,
      });
      expect(cancelled.status).toBe(200);

      await waitForTrigger();

      const windows = await getSpruceWindows();
      expect(
        windows.find((w) => w.sourceRef === `lessons/${roomLessonId}`),
      ).toBeUndefined();
    });
  });

  describe('Hope Scholarship submissions (legacy #799)', () => {
    let hopeStudentId: string;
    // Each Hope lesson gets its own back-to-back slot that day. They all used
    // to share one instant, which only worked while a lesson with no room
    // skipped the room check (#156).
    let hopeSlot = 0;

    async function hopeLesson(status: 'rendered' | 'no-show'): Promise<string> {
      const scheduledAt = new Date(
        new Date('2026-07-07T19:00:00Z').getTime() + hopeSlot++ * 30 * 60_000
      );
      const created = await callFunction<
        CreateLessonRequest,
        CreateLessonResponse
      >({
        functionName: 'lessons/createLesson',
        data: {
          studentId: hopeStudentId,
          teacherId: TEACHER_ID,
          scheduledAt,
          durationMinutes: 30,
          status: 'scheduled',
          blockId: blockFor(TEACHER_ID, scheduledAt),
        },
        idToken: adminUser.idToken,
      });
      const id = created.data!.lesson.id;
      await callFunction<UpdateLessonRequest>({
        functionName: 'lessons/updateLesson',
        data: { id, status },
        idToken: adminUser.idToken,
      });
      return id;
    }

    beforeAll(async () => {
      const res = await callFunction<
        CreateStudentRequest,
        CreateStudentResponse
      >({
        functionName: 'people/createStudent',
        data: {
          ...SAMPLE_STUDENT,
          name: 'Hope Queue Kid',
          primaryContactEmail: 'hopequeue@test.com',
          isHopeScholarship: true,
          registeredLessonLength: '30-min-full',
        },
        idToken: adminUser.idToken,
      });
      hopeStudentId = res.data!.student.id;
    });

    // This student is on no EMA product. Before #83 part 3 the lesson was
    // priced at $41.25 from a length table in code; now it has no price.
    it('lists a rendered Hope lesson as awaiting submission, with no price until a product is set', async () => {
      const lessonId = await hopeLesson('rendered');

      const queue = await callFunction<
        GetHopeQueueRequest,
        GetHopeQueueResponse
      >({
        functionName: 'hope/getHopeQueue',
        data: { studentId: hopeStudentId },
        idToken: adminUser.idToken,
      });

      expect(queue.status).toBe(200);
      const found = queue.data!.entries.find((e) => e.lesson.id === lessonId);
      expect(found).toBeTruthy();
      expect(found?.rateCents).toBeUndefined();
      expect(found?.rateSource).toBe('unpriced');
      expect(found?.submission).toBeUndefined();
      expect(queue.data!.totals.awaitingCount).toBeGreaterThan(0);
      expect(queue.data!.totals.unpricedCount).toBeGreaterThan(0);
      // Counted, never valued: nothing in this queue has a price yet.
      expect(queue.data!.totals.awaitingCents).toBe(0);
    });

    it('will not stamp a made-up price on a claim for a student on no product', async () => {
      const lessonId = await hopeLesson('rendered');

      // Marking paid needs no order, so only a product could price it.
      const result = await callFunction<
        RecordHopeSubmissionsRequest,
        RecordHopeSubmissionsResponse
      >({
        functionName: 'hope/recordHopeSubmissions',
        data: { lessonIds: [lessonId], status: 'paid' },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data!.recordedLessonIds).toEqual([]);
      expect(result.data!.skipped[0].reason).toMatch(/EMA product first/);
      expect(await getFirestoreDoc('hopeSubmissions', lessonId)).toBeFalsy();
    });

    it('never lists a no-show — Hope pays only for services rendered', async () => {
      const lessonId = await hopeLesson('no-show');

      const queue = await callFunction<
        GetHopeQueueRequest,
        GetHopeQueueResponse
      >({
        functionName: 'hope/getHopeQueue',
        data: { studentId: hopeStudentId },
        idToken: adminUser.idToken,
      });

      expect(
        queue.data!.entries.some((e) => e.lesson.id === lessonId),
      ).toBe(false);
    });

    it('refuses to claim a no-show even when asked directly', async () => {
      // The queue hiding it is not enough — the guard has to be on the write,
      // or a stale client could still claim public money for a lesson nobody
      // attended.
      const lessonId = await hopeLesson('no-show');

      const result = await callFunction<
        RecordHopeSubmissionsRequest,
        RecordHopeSubmissionsResponse
      >({
        functionName: 'hope/recordHopeSubmissions',
        data: { lessonIds: [lessonId], status: 'submitted' },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data!.recordedLessonIds).toEqual([]);
      expect(result.data!.skipped[0].reason).toMatch(/rendered/i);
    });

    it('records a claim, then marks it paid keeping the claimed rate', async () => {
      const lessonId = await hopeLesson('rendered');
      // Invoicing is against an EMA order; give this student one with room.
      await setFirestoreDoc('hopeOrders', 'order-legacy-queue', {
        studentId: hopeStudentId,
        productId: 'prod-legacy',
        priceCents: 4125,
        lessonCount: 20,
        orderedOn: new Date('2026-06-01T12:00:00Z'),
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      await callFunction<
        RecordHopeSubmissionsRequest,
        RecordHopeSubmissionsResponse
      >({
        functionName: 'hope/recordHopeSubmissions',
        data: {
          lessonIds: [lessonId],
          status: 'submitted',
          emaReference: 'EMA-123',
        },
        idToken: adminUser.idToken,
      });

      await callFunction<
        RecordHopeSubmissionsRequest,
        RecordHopeSubmissionsResponse
      >({
        functionName: 'hope/recordHopeSubmissions',
        data: { lessonIds: [lessonId], status: 'paid' },
        idToken: adminUser.idToken,
      });

      const queue = await callFunction<
        GetHopeQueueRequest,
        GetHopeQueueResponse
      >({
        functionName: 'hope/getHopeQueue',
        data: { studentId: hopeStudentId },
        idToken: adminUser.idToken,
      });

      const found = queue.data!.entries.find((e) => e.lesson.id === lessonId);
      expect(found?.submission?.status).toBe('paid');
      expect(found?.submission?.rateCents).toBe(4125);
      expect(found?.submission?.emaReference).toBe('EMA-123');
    });

    it('backfills lessons that already happened, without a block', async () => {
      // Hope pays backwards, so teaching that predates the portal is still
      // claimable — but only if it can be recorded at all. Block attribution
      // is waived for a backfill; see isBackfillSeries.
      const past = [
        new Date('2026-06-02T19:00:00Z'),
        new Date('2026-06-09T19:00:00Z'),
      ];

      const result = await callFunction<
        CreateLessonSeriesRequest,
        CreateLessonSeriesResponse
      >({
        functionName: 'lessons/createLessonSeries',
        data: {
          studentId: hopeStudentId,
          teacherId: TEACHER_ID,
          durationMinutes: 30,
          scheduledAts: past,
          status: 'rendered',
          blockId: null,
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data!.lessons).toHaveLength(2);
      expect(result.data!.lessons.every((l) => l.status === 'rendered')).toBe(
        true,
      );

      const queue = await callFunction<
        GetHopeQueueRequest,
        GetHopeQueueResponse
      >({
        functionName: 'hope/getHopeQueue',
        data: { studentId: hopeStudentId },
        idToken: adminUser.idToken,
      });

      for (const lesson of result.data!.lessons) {
        expect(
          queue.data!.entries.some((e) => e.lesson.id === lesson.id),
        ).toBe(true);
      }
    });

    it('still refuses a FUTURE lesson series without a block', async () => {
      // The backfill exemption must not become a hole that lets new lessons
      // skip block attribution entirely.
      const result = await callFunction<
        CreateLessonSeriesRequest,
        CreateLessonSeriesResponse
      >({
        functionName: 'lessons/createLessonSeries',
        data: {
          studentId: hopeStudentId,
          teacherId: TEACHER_ID,
          durationMinutes: 30,
          scheduledAts: [new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)],
          blockId: null,
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).not.toBe(200);
    });
  });

  describe('Needs Attention (legacy #807)', () => {
    // The classifiers are unit-tested. What this proves is the composition:
    // that the rows are actually derived from real Firestore state and land in
    // the right group. Assertions are on presence of specific rows rather than
    // exact totals, since earlier describes in this file seed their own data.

    async function attention(): Promise<GetNeedsAttentionResponse> {
      const res = await callFunction<
        GetNeedsAttentionRequest,
        GetNeedsAttentionResponse
      >({
        functionName: 'getNeedsAttention',
        data: {},
        idToken: adminUser.idToken,
      });
      expect(res.status).toBe(200);
      return res.data!;
    }

    function rowsOf(
      data: GetNeedsAttentionResponse,
      kind: string,
    ): Array<{ id: string; label: string }> {
      return data.groups.find((g) => g.kind === kind)?.rows ?? [];
    }

    it('never flags a Hope student for automatic invoicing', async () => {
      // createInvoice refuses Hope students outright, so the flag is meaningless
      // for them and the row would be noise no one can act on.
      const created = await callFunction<
        CreateStudentRequest,
        CreateStudentResponse
      >({
        functionName: 'people/createStudent',
        data: {
          ...SAMPLE_STUDENT,
          name: 'Attention Hope Student',
          primaryContactEmail: 'attention-hope@test.com',
          isHopeScholarship: true,
        },
        idToken: adminUser.idToken,
      });
      const sid = created.data!.student.id;

      // Hope lessons bill through EMA, so they never show up as unbilled
      // private-pay work.
      expect(
        rowsOf(await attention(), 'lesson-unbilled').some(
          (r) => r.id === sid,
        ),
      ).toBe(false);
    });

    it('flags a rendered lesson that never produced an invoice', async () => {
      const created = await callFunction<
        CreateStudentRequest,
        CreateStudentResponse
      >({
        functionName: 'people/createStudent',
        data: {
          ...SAMPLE_STUDENT,
          name: 'Attention Unbilled',
          primaryContactEmail: 'attention-unbilled@test.com',
        },
        idToken: adminUser.idToken,
      });
      const sid = created.data!.student.id;

      const lesson = await callFunction<
        CreateLessonRequest,
        CreateLessonResponse
      >({
        functionName: 'lessons/createLesson',
        data: {
          studentId: sid,
          teacherId: TEACHER_ID,
          scheduledAt: new Date('2026-08-01T15:00:00Z'),
          durationMinutes: 30,
          status: 'scheduled',
          blockId: blockFor(TEACHER_ID, new Date('2026-08-01T15:00:00Z')),
        },
        idToken: adminUser.idToken,
      });
      const lessonId = lesson.data!.lesson.id;
      await callFunction<UpdateLessonRequest>({
        functionName: 'lessons/updateLesson',
        data: { id: lessonId, status: 'rendered' },
        idToken: adminUser.idToken,
      });
      await waitForTrigger(3000);

      const rows = rowsOf(await attention(), 'lesson-unbilled');
      expect(rows.some((r) => r.id === lessonId)).toBe(true);
    });

    /**
     * A lesson the card already paid for is not a task (#111).
     *
     * The panel used to look only at invoices, and charging the card is the
     * studio's main way of billing — so nearly every billed lesson was listed
     * as "never invoiced", disagreeing with the lesson's own screen.
     */
    it('does not flag a lesson a card charge already paid for', async () => {
      const created = await callFunction<
        CreateStudentRequest,
        CreateStudentResponse
      >({
        functionName: 'people/createStudent',
        data: {
          ...SAMPLE_STUDENT,
          name: 'Attention Carded',
          primaryContactEmail: 'attention-carded@test.com',
        },
        idToken: adminUser.idToken,
      });
      const sid = created.data!.student.id;
      const at = new Date('2026-08-08T15:00:00Z');

      const lesson = await callFunction<
        CreateLessonRequest,
        CreateLessonResponse
      >({
        functionName: 'lessons/createLesson',
        data: {
          studentId: sid,
          teacherId: TEACHER_ID,
          scheduledAt: at,
          durationMinutes: 30,
          status: 'scheduled',
          blockId: blockFor(TEACHER_ID, at),
        },
        idToken: adminUser.idToken,
      });
      const lessonId = lesson.data!.lesson.id;
      await callFunction<UpdateLessonRequest>({
        functionName: 'lessons/updateLesson',
        data: { id: lessonId, status: 'rendered' },
        idToken: adminUser.idToken,
      });

      // Before the charge exists the lesson is a genuine task, which is what
      // makes the assertion after it mean something.
      expect(
        rowsOf(await attention(), 'lesson-unbilled').some(
          (r) => r.id === lessonId,
        ),
      ).toBe(true);

      await setFirestoreDoc('lessonScheduledCharges', `chg-${lessonId}`, {
        studentId: sid,
        ruleId: 'manual',
        lessonIds: [lessonId],
        amountCents: 3000,
        dueAt: at,
        status: 'paid',
        idempotencyKey: 'lc-0000000000000009',
        resolvedAt: at,
        createdAt: at,
        updatedAt: at,
      });
      await waitForTrigger(1000);

      expect(
        rowsOf(await attention(), 'lesson-unbilled').some(
          (r) => r.id === lessonId,
        ),
      ).toBe(false);
    });

    /**
     * A voided invoice is a cancelled ask, so the money is owed again (#111).
     * The panel's own inline set counted void invoices and kept the row hidden.
     */
    it('flags a lesson again once its only invoice is voided', async () => {
      const created = await callFunction<
        CreateStudentRequest,
        CreateStudentResponse
      >({
        functionName: 'people/createStudent',
        data: {
          ...SAMPLE_STUDENT,
          name: 'Attention Voided',
          primaryContactEmail: 'attention-voided@test.com',
        },
        idToken: adminUser.idToken,
      });
      const sid = created.data!.student.id;
      const at = new Date('2026-08-15T15:00:00Z');

      const lesson = await callFunction<
        CreateLessonRequest,
        CreateLessonResponse
      >({
        functionName: 'lessons/createLesson',
        data: {
          studentId: sid,
          teacherId: TEACHER_ID,
          scheduledAt: at,
          durationMinutes: 30,
          status: 'scheduled',
          blockId: blockFor(TEACHER_ID, at),
        },
        idToken: adminUser.idToken,
      });
      const lessonId = lesson.data!.lesson.id;
      await callFunction<UpdateLessonRequest>({
        functionName: 'lessons/updateLesson',
        data: { id: lessonId, status: 'rendered' },
        idToken: adminUser.idToken,
      });

      await setFirestoreDoc('invoices', `inv-${lessonId}`, {
        studentId: sid,
        status: 'sent',
        lineItems: [
          {
            id: 'line-1',
            description: '30-min lesson',
            lessonId,
            quantity: 1,
            unitAmountCents: 3000,
            subtotalCents: 3000,
          },
        ],
        totalCents: 3000,
        createdAt: at,
        updatedAt: at,
      });
      await waitForTrigger(1000);

      expect(
        rowsOf(await attention(), 'lesson-unbilled').some(
          (r) => r.id === lessonId,
        ),
      ).toBe(false);

      await callFunction<UpdateInvoiceRequest>({
        functionName: 'invoices/updateInvoice',
        data: { id: `inv-${lessonId}`, status: 'void' },
        idToken: adminUser.idToken,
      });
      await waitForTrigger(1000);

      expect(
        rowsOf(await attention(), 'lesson-unbilled').some(
          (r) => r.id === lessonId,
        ),
      ).toBe(true);
    });

    it('reports groups worst-first, and only non-empty ones', async () => {
      const data = await attention();
      expect(data.groups.every((g) => g.rows.length > 0)).toBe(true);
      const kinds = data.groups.map((g) => g.kind);
      const unbilledAt = kinds.indexOf('lesson-unbilled');
      const overdueAt = kinds.indexOf('invoice-overdue');
      if (unbilledAt >= 0 && overdueAt >= 0) {
        expect(unbilledAt).toBeLessThan(overdueAt);
      }
    });
  });

  describe('Lesson blocks (legacy #686)', () => {
    const BLOCK_TEACHER_ID = 'instructor-block-test';
    // 2026-09-01 is a Tuesday; block covers 10:00–12:00 ET.
    const TUE = new Date('2026-09-01T15:00:00Z'); // 11:00 ET, inside
    const TUE_BEFORE = new Date('2026-09-01T13:00:00Z'); // 09:00 ET, outside
    let blockId: string;

    it('lets an admin create a block, denies a lesson-teacher', async () => {
      const denied = await callFunction<CreateLessonBlockRequest>({
        functionName: 'lessons/createLessonBlock',
        data: {
          teacherId: BLOCK_TEACHER_ID,
          dayOfWeek: 2,
          startMinutes: 600,
          endMinutes: 720,
        },
        idToken: nonAdminUser.idToken,
      });
      expect([403, 500]).toContain(denied.status);

      const created = await callFunction<
        CreateLessonBlockRequest,
        CreateLessonBlockResponse
      >({
        functionName: 'lessons/createLessonBlock',
        data: {
          teacherId: BLOCK_TEACHER_ID,
          dayOfWeek: 2,
          startMinutes: 600,
          endMinutes: 720,
          label: 'Tue mornings',
        },
        idToken: adminUser.idToken,
      });
      expect(created.status).toBe(200);
      expect(created.data!.block.id).toBeTruthy();
      expect(created.data!.block.teacherId).toBe(BLOCK_TEACHER_ID);
      blockId = created.data!.block.id;
    });

    it('rejects an invalid block (end before start)', async () => {
      const result = await callFunction<CreateLessonBlockRequest>({
        functionName: 'lessons/createLessonBlock',
        data: {
          teacherId: BLOCK_TEACHER_ID,
          dayOfWeek: 2,
          startMinutes: 720,
          endMinutes: 600,
        },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });

    it('lists blocks for a teacher', async () => {
      const result = await callFunction<
        GetLessonBlocksRequest,
        GetLessonBlocksResponse
      >({
        functionName: 'lessons/getLessonBlocks',
        data: { teacherId: BLOCK_TEACHER_ID },
        idToken: adminUser.idToken,
      });
      expect(result.status).toBe(200);
      expect(result.data!.blocks.some((b) => b.id === blockId)).toBe(true);
      expect(
        result.data!.blocks.every((b) => b.teacherId === BLOCK_TEACHER_ID),
      ).toBe(true);
    });

    it('rejects a lesson with no block', async () => {
      const result = await callFunction<CreateLessonRequest>({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: BLOCK_TEACHER_ID,
          scheduledAt: TUE,
          durationMinutes: 30,
          status: 'scheduled',
        },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });

    it('rejects a lesson outside the block window', async () => {
      const result = await callFunction<CreateLessonRequest>({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: BLOCK_TEACHER_ID,
          scheduledAt: TUE_BEFORE,
          durationMinutes: 30,
          status: 'scheduled',
          blockId,
        },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });

    it('rejects a lesson attributed to another teacher’s block', async () => {
      const result = await callFunction<CreateLessonRequest>({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: TEACHER_ID, // block belongs to BLOCK_TEACHER_ID
          scheduledAt: TUE,
          durationMinutes: 30,
          status: 'scheduled',
          blockId,
        },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });

    it('accepts a lesson inside the block window', async () => {
      const result = await callFunction<
        CreateLessonRequest,
        CreateLessonResponse
      >({
        functionName: 'lessons/createLesson',
        data: {
          studentId,
          teacherId: BLOCK_TEACHER_ID,
          scheduledAt: TUE,
          durationMinutes: 30,
          status: 'scheduled',
          blockId,
        },
        idToken: adminUser.idToken,
      });
      expect(result.status).toBe(200);
      expect(result.data!.lesson.blockId).toBe(blockId);
    });

    it('updates and deletes a block (admin only)', async () => {
      const updated = await callFunction<
        UpdateLessonBlockRequest,
        UpdateLessonBlockResponse
      >({
        functionName: 'lessons/updateLessonBlock',
        data: { id: blockId, label: 'Tue mornings (updated)' },
        idToken: adminUser.idToken,
      });
      expect(updated.status).toBe(200);
      expect(updated.data!.block.label).toBe('Tue mornings (updated)');

      const deleted = await callFunction<
        DeleteLessonBlockRequest,
        DeleteLessonBlockResponse
      >({
        functionName: 'lessons/deleteLessonBlock',
        data: { id: blockId },
        idToken: adminUser.idToken,
      });
      expect(deleted.status).toBe(200);
      expect(deleted.data!.success).toBe(true);
    });
  });

  describe('EMA products price Hope lessons', () => {
    let pricedStudentId: string;
    let productId: string;

    beforeAll(async () => {
      const res = await callFunction<CreateStudentRequest, CreateStudentResponse>({
        functionName: 'people/createStudent',
        data: {
          ...SAMPLE_STUDENT,
          name: 'EMA Priced Kid',
          instrument: 'guitar',
          primaryContactEmail: 'emapriced@test.com',
          isHopeScholarship: true,
          // The old table priced this at $41.25; EMA pays $30.
          registeredLessonLength: '30-min-full',
        },
        idToken: adminUser.idToken,
      });
      pricedStudentId = res.data!.student.id;
    });

    it('saves a product from the portal, and only for admins', async () => {
      const product = {
        emaProductId: '137571',
        name: 'Standard Child Guitar Lesson 30 minutes',
        priceCents: 3000,
        active: true,
      };

      const refused = await callFunction<SaveHopeProductRequest, SaveHopeProductResponse>({
        functionName: 'hope/saveHopeProduct',
        data: product,
        idToken: nonAdminUser.idToken,
      });
      expect(refused.status).not.toBe(200);

      const saved = await callFunction<SaveHopeProductRequest, SaveHopeProductResponse>({
        functionName: 'hope/saveHopeProduct',
        data: product,
        idToken: adminUser.idToken,
      });
      expect(saved.status).toBe(200);
      productId = saved.data!.product.id;

      const listed = await callFunction<GetHopeProductsRequest, GetHopeProductsResponse>({
        functionName: 'hope/getHopeProducts',
        data: {},
        idToken: adminUser.idToken,
      });
      expect(listed.data!.products).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: productId, priceCents: 3000 }),
        ])
      );
    });

    it('refuses a product with no price', async () => {
      const res = await callFunction<SaveHopeProductRequest, SaveHopeProductResponse>({
        functionName: 'hope/saveHopeProduct',
        data: { emaProductId: '1', name: 'Nothing', priceCents: 0, active: true },
        idToken: adminUser.idToken,
      });
      expect(res.status).not.toBe(200);
    });

    it("queues, claims and pays out the student's lessons at the product price", async () => {
      await callFunction<UpdateStudentRequest>({
        functionName: 'people/updateStudent',
        data: { id: pricedStudentId, hopeProductId: productId },
        idToken: adminUser.idToken,
      });

      const at = new Date('2026-07-08T19:00:00Z');
      const created = await callFunction<CreateLessonRequest, CreateLessonResponse>({
        functionName: 'lessons/createLesson',
        data: {
          studentId: pricedStudentId,
          teacherId: TEACHER_ID,
          scheduledAt: at,
          durationMinutes: 30,
          status: 'scheduled',
          blockId: blockFor(TEACHER_ID, at),
        },
        idToken: adminUser.idToken,
      });
      const lessonId = created.data!.lesson.id;
      await callFunction<UpdateLessonRequest>({
        functionName: 'lessons/updateLesson',
        data: { id: lessonId, status: 'rendered' },
        idToken: adminUser.idToken,
      });

      const queue = await callFunction<GetHopeQueueRequest, GetHopeQueueResponse>({
        functionName: 'hope/getHopeQueue',
        data: { studentId: pricedStudentId },
        idToken: adminUser.idToken,
      });
      const entry = queue.data!.entries.find((e) => e.lesson.id === lessonId);
      expect(entry?.rateCents).toBe(3000);
      expect(entry?.rateSource).toBe('product');

      // Invoicing is against an EMA order for the product.
      const ordered = await callFunction<SaveHopeOrderRequest, SaveHopeOrderResponse>({
        functionName: 'hope/saveHopeOrder',
        data: {
          studentId: pricedStudentId,
          productId,
          lessonCount: 4,
          orderedOn: new Date('2026-07-01T12:00:00Z'),
        },
        idToken: adminUser.idToken,
      });
      expect(ordered.status).toBe(200);

      const recorded = await callFunction<
        RecordHopeSubmissionsRequest,
        RecordHopeSubmissionsResponse
      >({
        functionName: 'hope/recordHopeSubmissions',
        data: { lessonIds: [lessonId], status: 'submitted' },
        idToken: adminUser.idToken,
      });
      expect(recorded.data!.recordedLessonIds).toEqual([lessonId]);
      const claim = await getFirestoreDoc('hopeSubmissions', lessonId);
      expect(claim?.['rateCents']).toBe(3000);
    });
  });

  describe('EMA orders gate Hope invoicing', () => {
    let studentIdForOrders: string;
    let productId: string;
    const taught: string[] = [];

    beforeAll(async () => {
      const product = await callFunction<SaveHopeProductRequest, SaveHopeProductResponse>({
        functionName: 'hope/saveHopeProduct',
        data: {
          emaProductId: '103772',
          name: 'Suzuki Violin Lesson - 30 min',
          priceCents: 3250,
          active: true,
        },
        idToken: adminUser.idToken,
      });
      productId = product.data!.product.id;

      const res = await callFunction<CreateStudentRequest, CreateStudentResponse>({
        functionName: 'people/createStudent',
        data: {
          ...SAMPLE_STUDENT,
          name: 'EMA Order Kid',
          primaryContactEmail: 'emaorder@test.com',
          isHopeScholarship: true,
          hopeProductId: productId,
        },
        idToken: adminUser.idToken,
      });
      studentIdForOrders = res.data!.student.id;

      for (const iso of [
        '2026-07-14T19:00:00Z',
        '2026-07-21T19:00:00Z',
        '2026-07-28T19:00:00Z',
      ]) {
        const at = new Date(iso);
        const created = await callFunction<CreateLessonRequest, CreateLessonResponse>({
          functionName: 'lessons/createLesson',
          data: {
            studentId: studentIdForOrders,
            teacherId: TEACHER_ID,
            scheduledAt: at,
            durationMinutes: 30,
            status: 'scheduled',
            blockId: blockFor(TEACHER_ID, at),
          },
          idToken: adminUser.idToken,
        });
        const id = created.data!.lesson.id;
        await callFunction<UpdateLessonRequest>({
          functionName: 'lessons/updateLesson',
          data: { id, status: 'rendered' },
          idToken: adminUser.idToken,
        });
        taught.push(id);
      }
    });

    const queue = () =>
      callFunction<GetHopeQueueRequest, GetHopeQueueResponse>({
        functionName: 'hope/getHopeQueue',
        data: { studentId: studentIdForOrders },
        idToken: adminUser.idToken,
      });
    const stateOf = (res: Awaited<ReturnType<typeof queue>>, id: string) =>
      res.data!.entries.find((e) => e.lesson.id === id)?.state?.kind;

    it('with no order, taught lessons need one and cannot be invoiced', async () => {
      const before = await queue();
      expect(taught.map((id) => stateOf(before, id))).toEqual([
        'needs-order',
        'needs-order',
        'needs-order',
      ]);

      const refused = await callFunction<
        RecordHopeSubmissionsRequest,
        RecordHopeSubmissionsResponse
      >({
        functionName: 'hope/recordHopeSubmissions',
        data: { lessonIds: [taught[0]], status: 'submitted' },
        idToken: adminUser.idToken,
      });
      expect(refused.data!.recordedLessonIds).toEqual([]);
      expect(refused.data!.skipped[0].reason).toMatch(/Record the family’s order first/);
    });

    it('only admins can record an order', async () => {
      const res = await callFunction<SaveHopeOrderRequest, SaveHopeOrderResponse>({
        functionName: 'hope/saveHopeOrder',
        data: {
          studentId: studentIdForOrders,
          productId,
          lessonCount: 2,
          orderedOn: new Date('2026-07-01T12:00:00Z'),
        },
        idToken: nonAdminUser.idToken,
      });
      expect(res.status).not.toBe(200);
    });

    it('an order of two makes the two oldest ready, invoices them, and holds its count', async () => {
      const saved = await callFunction<SaveHopeOrderRequest, SaveHopeOrderResponse>({
        functionName: 'hope/saveHopeOrder',
        data: {
          studentId: studentIdForOrders,
          productId,
          lessonCount: 2,
          emaOrderId: '55501',
          orderedOn: new Date('2026-07-01T12:00:00Z'),
        },
        idToken: adminUser.idToken,
      });
      expect(saved.status).toBe(200);
      const order = saved.data!.order;
      expect(order.priceCents).toBe(3250);

      const after = await queue();
      expect(taught.map((id) => stateOf(after, id))).toEqual([
        'ready-to-invoice',
        'ready-to-invoice',
        'needs-order',
      ]);
      expect(after.data!.orders.find((o) => o.id === order.id)?.remaining).toBe(0);

      const invoiced = await callFunction<
        RecordHopeSubmissionsRequest,
        RecordHopeSubmissionsResponse
      >({
        functionName: 'hope/recordHopeSubmissions',
        data: {
          lessonIds: [taught[0], taught[1]],
          status: 'submitted',
          emaReference: 'INV-1',
        },
        idToken: adminUser.idToken,
      });
      expect(invoiced.data!.recordedLessonIds).toEqual([taught[0], taught[1]]);
      const claim = await getFirestoreDoc('hopeSubmissions', taught[0]);
      expect(claim?.['orderId']).toBe(order.id);
      expect(claim?.['rateCents']).toBe(3250);
      expect(claim?.['emaReference']).toBe('INV-1');

      const done = await queue();
      expect(stateOf(done, taught[0])).toBe('invoiced');
      expect(done.data!.totals.invoicedCount).toBe(2);
      expect(done.data!.totals.needsOrderCount).toBe(1);

      // Two lessons are invoiced against it in the portal; it cannot be for one.
      const lowered = await callFunction<SaveHopeOrderRequest, SaveHopeOrderResponse>({
        functionName: 'hope/saveHopeOrder',
        data: {
          id: order.id,
          studentId: studentIdForOrders,
          productId,
          lessonCount: 1,
          orderedOn: new Date('2026-07-01T12:00:00Z'),
        },
        idToken: adminUser.idToken,
      });
      expect(lowered.status).not.toBe(200);
    });

    it("an edit changes the order's EMA order ID, and clearing it removes it (#213)", async () => {
      const orderedOn = new Date('2026-07-20T12:00:00Z');
      const created = await callFunction<SaveHopeOrderRequest, SaveHopeOrderResponse>({
        functionName: 'hope/saveHopeOrder',
        data: {
          studentId: studentIdForOrders,
          productId,
          lessonCount: 1,
          emaOrderId: '55510',
          orderedOn,
        },
        idToken: adminUser.idToken,
      });
      expect(created.status).toBe(200);
      const orderId = created.data!.order.id;

      const edited = await callFunction<SaveHopeOrderRequest, SaveHopeOrderResponse>({
        functionName: 'hope/saveHopeOrder',
        data: {
          id: orderId,
          studentId: studentIdForOrders,
          productId,
          lessonCount: 1,
          emaOrderId: '55519',
          orderedOn,
        },
        idToken: adminUser.idToken,
      });
      expect(edited.status).toBe(200);
      expect(edited.data!.order).toMatchObject({ id: orderId, emaOrderId: '55519' });
      expect((await getFirestoreDoc('hopeOrders', orderId))?.['emaOrderId']).toBe('55519');
      // What the Hope page reads back after the save.
      const listed = (await queue()).data!.orders.find((o) => o.id === orderId);
      expect(listed?.emaOrderId).toBe('55519');

      // The dialog sends no emaOrderId for a blank field.
      const cleared = await callFunction<SaveHopeOrderRequest, SaveHopeOrderResponse>({
        functionName: 'hope/saveHopeOrder',
        data: {
          id: orderId,
          studentId: studentIdForOrders,
          productId,
          lessonCount: 1,
          orderedOn,
        },
        idToken: adminUser.idToken,
      });
      expect(cleared.status).toBe(200);
      expect(cleared.data!.order.emaOrderId).toBeUndefined();
      expect((await getFirestoreDoc('hopeOrders', orderId))?.['emaOrderId']).toBeNull();
    });
  });
});

import {
  createTestUser,
  clearAuthEmulator,
  clearFirestoreEmulator,
  setFirestoreDoc,
  getFirestoreDoc,
  callFunction,
  ADMIN_USER,
} from '@maple/firebase/integration-test-utils';
import {
  createClient,
  hopeApi,
  lessonsApi,
  peopleApi,
} from '@maple/ts/firebase/api-contract';

/**
 * Lessons, weekly times and Hope orders, called the way the portal calls them
 * (ADR-041): dates go out as dates and come back as dates. The other specs here
 * call the way a page without the contract does.
 */
describe('With the typed contract', () => {
  const TEACHER_ID = 'instructor-contract-teacher';
  /** A Tuesday, 4pm in the shop's time zone, with no clock change that month. */
  const FIRST = new Date('2027-06-01T20:00:00.000Z');
  const WEEK_MS = 7 * 24 * 3600 * 1000;
  let idToken: string;
  let studentId: string;

  const send = async (router: string, route: string, data: unknown) => {
    const result = await callFunction<unknown, unknown>({
      functionName: `${router}/${route}`,
      data,
      idToken,
    });
    expect(result.error).toBeUndefined();
    return result.data;
  };
  const lessons = createClient(lessonsApi, send);
  const hope = createClient(hopeApi, send);

  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
    const admin = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    idToken = admin.idToken;
    await setFirestoreDoc('admins', admin.uid, {
      userId: admin.uid,
      email: admin.email,
    });
    const { student } = await createClient(peopleApi, send).createStudent({
      name: 'Test Student',
      instrument: 'violin',
      isAdultStudent: false,
      primaryTeacherId: TEACHER_ID,
      isHopeScholarship: true,
      primaryContactName: 'Test Parent',
      primaryContactEmail: 'parent@example.com',
      status: 'active',
    });
    studentId = student.id;
  }, 30000);

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  it('books a series, moves one lesson and stores nothing extra', async () => {
    const second = new Date(FIRST.getTime() + WEEK_MS);
    const booked = await lessons.createLessonSeries({
      studentId,
      teacherId: TEACHER_ID,
      durationMinutes: 30,
      scheduledAts: [FIRST, second],
      blockStrategy: { mode: 'create' },
    });
    expect(booked.lessons.map((l) => l.scheduledAt)).toEqual([FIRST, second]);

    const later = new Date(second.getTime() + 30 * 60 * 1000);
    const { lesson } = await lessons.updateLesson({
      id: booked.lessons[1].id,
      scheduledAt: later,
      blockStrategy: { mode: 'create' },
    });
    expect(lesson.scheduledAt).toEqual(later);

    const read = await lessons.getLessons({ studentId });
    expect(read.lessons.map((l) => l.scheduledAt.getTime()).sort()).toEqual([
      FIRST.getTime(),
      later.getTime(),
    ]);
    expect(await getFirestoreDoc('lessons', lesson.id)).not.toHaveProperty('__meta');
  }, 30000);

  it('keeps the start and end of a weekly time', async () => {
    const endsOn = new Date(FIRST.getTime() + 8 * WEEK_MS);
    // The series above made this block.
    const { blocks } = await lessons.getLessonBlocks({ teacherId: TEACHER_ID });
    const block = blocks.find((b) => b.dayOfWeek === 2 && b.startMinutes === 16 * 60);
    expect(block?.createdAt).toBeInstanceOf(Date);
    const { schedule } = await lessons.createStudentLessonSchedule({
      studentId,
      teacherId: TEACHER_ID,
      blockId: block?.id ?? '',
      dayOfWeek: 2,
      startMinutes: 16 * 60,
      durationMinutes: 30,
      startsOn: FIRST,
    } as Parameters<typeof lessons.createStudentLessonSchedule>[0]);
    expect(schedule.startsOn).toEqual(FIRST);

    await lessons.updateStudentLessonSchedule({ id: schedule.id, endsOn });
    const read = await lessons.getStudentLessonSchedules({ studentId });
    expect(read.schedules).toMatchObject([{ startsOn: FIRST, endsOn }]);
    expect(
      await getFirestoreDoc('studentLessonSchedules', schedule.id)
    ).not.toHaveProperty('__meta');
  }, 30000);

  it('records the day a Hope order was placed', async () => {
    const orderedOn = new Date('2027-05-20T16:00:00.000Z');
    const { product } = await hope.saveHopeProduct({
      emaProductId: '100',
      name: 'Test lesson, 30 minutes',
      priceCents: 4000,
      active: true,
    });
    const { order } = await hope.saveHopeOrder({
      studentId,
      productId: product.id,
      lessonCount: 4,
      orderedOn,
    });
    expect(order.orderedOn).toEqual(orderedOn);
    const queue = await hope.getHopeQueue({ studentId });
    expect(queue.orders).toMatchObject([{ id: order.id, orderedOn }]);
  }, 30000);
});

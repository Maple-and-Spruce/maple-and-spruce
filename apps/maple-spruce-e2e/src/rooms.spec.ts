import { test, expect, type Page } from '@playwright/test';
import {
  deleteFirestoreDoc,
  listFirestoreDocs,
  setFirestoreDoc,
} from '@maple/firebase/integration-test-utils';
import { SCHEDULE_TIME_ZONE, weekdayIndexInZone } from '@maple/ts/domain';
import { ADMIN, MT_TEACHER } from './fixtures';
import { signIn } from './sign-in';
import { studioTime } from './student-management-seed';

/**
 * Managed rooms (#39), assembled: an admin adds a room, then an event, a lesson
 * and a class are each put in it through their own forms, and all three show on
 * that room's schedule and not on the Spruce Room's.
 */
const ROOM = 'Test Loft';
const TEACHER_ID = 'e2e-rooms-teacher';
const STUDENT_ID = 'e2e-rooms-student';
const CLASS_NAME = 'Test Basket Weaving';

async function seed(): Promise<void> {
  // A retry starts without the room, and with nothing booked in it.
  for (const doc of await listFirestoreDocs('rooms')) {
    await deleteFirestoreDoc('rooms', doc.id);
  }
  for (const doc of await listFirestoreDocs('lessons')) {
    if (doc.data['studentId'] === STUDENT_ID) {
      await deleteFirestoreDoc('lessons', doc.id);
    }
  }
  const now = new Date();
  const stamps = { createdAt: now, updatedAt: now };
  await setFirestoreDoc('instructors', TEACHER_ID, {
    name: 'Rooms Teacher',
    email: 'rooms-teacher@example.com',
    status: 'active',
    ...stamps,
  });
  await setFirestoreDoc('lessonBlocks', 'e2e-rooms-block', {
    teacherId: TEACHER_ID,
    dayOfWeek: weekdayIndexInZone(studioTime(now, 3, 0), SCHEDULE_TIME_ZONE),
    startMinutes: 9 * 60,
    endMinutes: 20 * 60,
    ...stamps,
  });
  await setFirestoreDoc('students', STUDENT_ID, {
    name: 'Aspen Fielding',
    instrument: 'violin',
    isAdultStudent: true,
    isHopeScholarship: false,
    primaryTeacherId: TEACHER_ID,
    registeredLessonLength: '30-min-full',
    primaryContactName: 'Aspen Fielding',
    primaryContactEmail: 'aspen@example.com',
    status: 'active',
    ...stamps,
  });
  await setFirestoreDoc('classes', 'e2e-rooms-class', {
    name: CLASS_NAME,
    description: 'Weave a small basket to take home.',
    shortDescription: 'Weave a basket',
    instructorId: TEACHER_ID,
    sessions: [{ dateTime: studioTime(now, 5, 18 * 60) }],
    firstSessionAt: studioTime(now, 5, 18 * 60),
    durationMinutes: 120,
    capacity: 8,
    priceCents: 4500,
    skillLevel: 'beginner',
    status: 'published',
    ...stamps,
  });
}

async function pickRoom(page: Page): Promise<void> {
  await page.getByRole('combobox', { name: 'Room', exact: true }).click();
  await page.getByRole('option', { name: ROOM }).click();
}

test.describe('Rooms', () => {
  // The studio's clock, as staff have it. On CI's UTC the evening class runs past
  // midnight, and the schedule rightly lists it under both days.
  test.use({ timezoneId: SCHEDULE_TIME_ZONE });
  test.beforeEach(seed);

  test('an event, a lesson and a class can each be booked in a new room', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await signIn(page, ADMIN, 'Calendar');

    await page.goto('/rooms');
    await expect(page.getByText('Spruce Room')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Add room' }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel(/Room name/).fill(ROOM);
    await form.getByRole('button', { name: 'Add room' }).click();
    await expect(page.getByRole('button', { name: `Retire ${ROOM}` })).toBeVisible();

    // An event.
    await page.goto('/book-room');
    await page.getByLabel(/What's the booking/).fill('Private rental');
    await pickRoom(page);
    await page.getByRole('button', { name: 'Book the room' }).click();
    await expect(page.getByText('Booked the room: Private rental')).toBeVisible();

    // A lesson.
    await page.goto(`/students/${STUDENT_ID}?tab=settings`);
    await page.getByRole('button', { name: 'Add a lesson' }).click({ timeout: 30_000 });
    const lesson = page.getByRole('dialog');
    await pickRoom(page);
    await lesson.getByRole('button', { name: /schedule lesson/i }).click();
    await expect(lesson).toBeHidden({ timeout: 20_000 });

    // A class.
    await page.goto('/classes');
    await page
      .getByRole('row')
      .filter({ hasText: CLASS_NAME })
      .getByRole('button', { name: 'Edit' })
      .click({ timeout: 30_000 });
    await pickRoom(page);
    await page.getByRole('dialog').getByRole('button', { name: /update|save/i }).click();
    await expect(page.getByRole('dialog')).toBeHidden({ timeout: 20_000 });

    // The lesson's and class's bookings are written by triggers a moment later.
    await expect(async () => {
      await page.goto('/room-schedule');
      await pickRoom(page);
      await expect(page.getByText('Private rental')).toBeVisible({ timeout: 5_000 });
      await expect(page.getByText('Music Lesson')).toBeVisible({ timeout: 1_000 });
      await expect(page.getByText(CLASS_NAME)).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 40_000 });
    if (process.env['ROOMS_SHOT']) await page.screenshot({ path: process.env['ROOMS_SHOT'] });

    await page.goto('/room-schedule');
    await expect(page.getByTestId('room-schedule-range')).toBeVisible();
    await expect(page.getByRole('main').getByText('Private rental')).toHaveCount(0);

    // Booked, so it can't be retired.
    await page.goto('/rooms');
    await page.getByRole('button', { name: `Retire ${ROOM}` }).click({ timeout: 30_000 });
    await expect(page.getByText(/upcoming bookings/)).toBeVisible();
  });

  test('a teacher can book rooms but not manage them', async ({ page }) => {
    await signIn(page, MT_TEACHER, 'Book a Room');
    await expect(page.getByRole('link', { name: 'Rooms', exact: true })).toHaveCount(0);
    await page.goto('/rooms');
    await expect(page.getByText(/don't currently have access/i)).toBeVisible();
  });
});

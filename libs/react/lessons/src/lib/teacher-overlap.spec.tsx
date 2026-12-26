// @vitest-environment jsdom
/** Every place that books a lesson warns about the teacher's others, and still saves. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Instructor, Lesson } from '@maple/ts/domain';

const AT = new Date('2026-12-08T21:00:00Z');
const lesson = (over: Partial<Lesson> = {}): Lesson => ({
  id: 'mine',
  studentId: 'stu-1',
  teacherId: 't1',
  scheduledAt: AT,
  durationMinutes: 30,
  room: 'spruce',
  virtual: true,
  status: 'scheduled',
  createdAt: AT,
  updatedAt: AT,
  ...over,
});

const mocks = vi.hoisted(() => ({ useTeacherLessons: vi.fn() }));
vi.mock('@maple/react/data/room-schedule', () => ({
  useTeacherLessons: mocks.useTeacherLessons,
}));
vi.mock('@maple/react/rooms', () => ({
  RoomSelect: () => null,
  RoomAvailability: () => null,
}));

import { EditLessonDialog } from './EditLessonDialog';
import { NextLessonsPanel } from './NextLessonsPanel';
import { ScheduleLessonDialog } from './ScheduleLessonDialog';

const instructors = [{ id: 't1', name: 'Test Teacher' }] as Instructor[];
const other = lesson({ id: 'other', studentId: 'stu-2', virtual: false });
const studentName = (id: string) => (id === 'stu-2' ? 'Olive Thompson' : undefined);

afterEach(cleanup);

describe('teacher overlap in the lesson dialogs', () => {
  it('warns on an online lesson being edited, not about itself, and saves', async () => {
    mocks.useTeacherLessons.mockReturnValue({
      teacherLessonsState: { status: 'success', data: [lesson(), other] },
    });
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(
      <EditLessonDialog
        open
        onClose={vi.fn()}
        lesson={lesson()}
        primaryTeacherId="t1"
        instructors={instructors}
        blocks={[]}
        studentName={studentName}
        onSubmit={onSubmit}
      />,
    );
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /Test Teacher already has a lesson then: .* with Olive Thompson/,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  });

  it('warns once a new lesson is switched to online', async () => {
    const now = new Date('2026-12-08T20:10:00Z'); // opens on the next hour: AT
    mocks.useTeacherLessons.mockReturnValue({
      teacherLessonsState: { status: 'success', data: [other] },
    });
    const onCreateSingle = vi.fn().mockResolvedValue(undefined);
    render(
      <ScheduleLessonDialog
        open
        onClose={vi.fn()}
        studentId="stu-1"
        defaultTeacherId="t1"
        instructors={instructors}
        blocks={[]}
        now={now}
        studentName={studentName}
        onCreateSingle={onCreateSingle}
        onCreateSeries={vi.fn()}
      />,
    );
    // In the same room, the room check speaks for it.
    expect(screen.queryByText(/already has a lesson/)).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Online lesson' }));
    expect(await screen.findByText(/already has a lesson then/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Schedule lesson' }));
    await waitFor(() => expect(onCreateSingle).toHaveBeenCalledTimes(1));
  });
});

describe('teacher overlap on Next lessons', () => {
  const NEXT = new Date('2026-12-15T21:00:00Z');
  const panel = (busy = false) => (
    <NextLessonsPanel
      viewState={{
        status: 'success',
        data: {
          noSlot: false,
          items: [
            { key: 'mine', lessonId: 'mine', scheduledAt: AT, durationMinutes: 30 },
            { key: 'new', scheduledAt: NEXT, durationMinutes: 30 },
          ],
        },
      }}
      priceOf={() => 4000}
      isHope={false}
      cardLabel="Visa ••4242"
      busy={busy}
      overlapCheck={{
        teacherId: 't1',
        teacherName: 'Test Teacher',
        durationMinutes: 30,
        room: 'spruce',
        studentName,
      }}
      onMove={vi.fn()}
      onCharge={vi.fn()}
      onInvoice={vi.fn()}
      onBook={vi.fn()}
      onBookMore={vi.fn()}
      onSetWeeklyTime={vi.fn()}
    />
  );

  it('warns about a date not booked yet, and still lets her book', () => {
    mocks.useTeacherLessons.mockReturnValue({
      teacherLessonsState: {
        status: 'success',
        data: [
          lesson({ id: 'other', studentId: 'stu-2', scheduledAt: NEXT }),
          // Over the lesson already booked, which is not being booked now.
          lesson({ id: 'past-choice', studentId: 'stu-2' }),
        ],
      },
    });
    const { rerender } = render(panel());
    const text = screen.getByRole('alert').textContent;
    expect(text).toMatch(/already has a lesson then: Tue, Dec 15.*\(online\)/);
    expect(text).toMatch(/You can still book\./);
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: /^Charge/ }).disabled,
    ).toBe(false);

    rerender(panel(true));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

// @vitest-environment jsdom
/** Both lesson dialogs warn about the teacher's other lessons, and still save. */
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

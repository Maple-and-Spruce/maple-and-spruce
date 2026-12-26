import type { Meta, StoryObj } from '@storybook/react';
import { expect, within } from 'storybook/test';
import type { Lesson } from '@maple/ts/domain';
import { TeacherOverlapNotice } from './TeacherOverlap';

const busy: Lesson = {
  id: 'busy',
  studentId: 'student-002',
  teacherId: 'instructor-001',
  scheduledAt: new Date('2026-12-08T21:00:00Z'), // Tue 4:00 PM
  durationMinutes: 30,
  room: 'spruce',
  status: 'scheduled',
  createdAt: new Date('2026-12-01T12:00:00Z'),
  updatedAt: new Date('2026-12-01T12:00:00Z'),
};
const week = (n: number): Date =>
  new Date(busy.scheduledAt.getTime() + n * 7 * 86_400_000);

const meta = {
  component: TeacherOverlapNotice,
  title: 'Lessons/TeacherOverlap',
  args: {
    teacherId: 'instructor-001',
    teacherName: 'Sarah Miller',
    starts: [busy.scheduledAt],
    durationMinutes: 30,
    room: null,
    studentName: () => 'Olive Thompson',
    lessonsState: { status: 'success', data: [busy] },
  },
} satisfies Meta<typeof TeacherOverlapNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OnlineOverALessonInTheRoom: Story = {
  play: async ({ canvasElement }) => {
    const alert = within(canvasElement).getByRole('alert');
    await expect(alert).toHaveTextContent(
      'Sarah Miller already has a lesson then: Tue, Dec 8, 4:00 PM–4:30 PM with Olive Thompson. You can still save.',
    );
  },
};

export const InTheRoomOverAnOnlineLesson: Story = {
  args: {
    room: 'spruce',
    lessonsState: { status: 'success', data: [{ ...busy, virtual: true }] },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent('(online)');
  },
};

export const SeriesWithSeveral: Story = {
  args: {
    room: 'spruce',
    starts: [0, 1, 2, 3, 4].map(week),
    lessonsState: {
      status: 'success',
      data: [0, 1, 2, 3, 4].map((n) => ({
        ...busy,
        id: `busy-${n}`,
        scheduledAt: week(n),
        virtual: true,
      })),
    },
  },
  play: async ({ canvasElement }) => {
    const alert = within(canvasElement).getByRole('alert');
    await expect(alert).toHaveTextContent('already has 5 lessons then');
    await expect(alert).toHaveTextContent('and 2 more');
  },
};

export const TeacherIsFree: Story = {
  args: { starts: [new Date('2026-12-08T21:30:00Z')] },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('alert')).not.toBeInTheDocument();
  },
};

/** Not known yet is not the same as free. */
export const Loading: Story = {
  args: { lessonsState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByLabelText(/checking the teacher/i),
    ).toBeInTheDocument();
  },
};

export const CouldNotCheck: Story = {
  args: { lessonsState: { status: 'error', error: 'offline' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/couldn.t check/i)).toBeInTheDocument();
  },
};

export const BeforeBookingNextLessons: Story = {
  args: { action: 'book' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(
      'You can still book.',
    );
  },
};

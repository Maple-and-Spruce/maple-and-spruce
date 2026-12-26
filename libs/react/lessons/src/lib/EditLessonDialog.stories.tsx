import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import type { Lesson } from '@maple/ts/domain';
import {
  mockInstructor,
  mockInstructor2,
  mockLessonBlockTuesday,
} from '@maple/react/storybook-fixtures';
import { EditLessonDialog } from './EditLessonDialog';

/** Tuesday 2026-12-08 at 4:00 PM, inside the teacher's Tuesday block. */
const lesson: Lesson = {
  id: 'lesson-1',
  studentId: 'student-001',
  teacherId: mockInstructor.id,
  scheduledAt: new Date('2026-12-08T21:00:00Z'),
  durationMinutes: 30,
  blockId: mockLessonBlockTuesday.id,
  room: 'spruce',
  status: 'scheduled',
  createdAt: new Date('2026-12-01T12:00:00Z'),
  updatedAt: new Date('2026-12-01T12:00:00Z'),
};

const meta = {
  component: EditLessonDialog,
  title: 'Lessons/EditLessonDialog',
  parameters: { layout: 'centered' },
  args: {
    open: true,
    onClose: fn(),
    lesson,
    primaryTeacherId: mockInstructor.id,
    instructors: [mockInstructor, mockInstructor2],
    blocks: [mockLessonBlockTuesday],
    onSubmit: fn().mockResolvedValue(undefined),
  },
} satisfies Meta<typeof EditLessonDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const InPerson: Story = {
  play: async ({ args }) => {
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.click(dialog.getByRole('button', { name: 'Update' }));
    await waitFor(() =>
      expect(args.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          virtual: false,
          room: 'spruce',
          blockId: mockLessonBlockTuesday.id,
        }),
      ),
    );
  },
};

/** Going online drops the block and the room from the form and the save. */
export const SwitchToOnline: Story = {
  play: async ({ args }) => {
    const dialog = within(await screen.findByRole('dialog'));
    await expect(dialog.getByLabelText('Block')).toBeInTheDocument();

    await userEvent.click(dialog.getByRole('switch', { name: 'Online lesson' }));
    await expect(dialog.queryByLabelText('Block')).not.toBeInTheDocument();
    await expect(dialog.queryByLabelText(/^room/i)).not.toBeInTheDocument();

    await userEvent.click(dialog.getByRole('button', { name: 'Update' }));
    await waitFor(() =>
      expect(args.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ virtual: true, blockId: null }),
      ),
    );
  },
};

/** An online lesson opens with the switch on. */
export const AlreadyOnline: Story = {
  args: { lesson: { ...lesson, virtual: true, blockId: null } },
  play: async () => {
    const dialog = within(await screen.findByRole('dialog'));
    await waitFor(() =>
      expect(dialog.getByRole('switch', { name: 'Online lesson' })).toBeChecked(),
    );
  },
};

import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, screen, userEvent, within } from 'storybook/test';
import { mockInstructors, mockStudents } from '@maple/react/storybook-fixtures';
import { BackfillLessonsDialog } from './BackfillLessonsDialog';

const meta: Meta<typeof BackfillLessonsDialog> = {
  title: 'Lessons/BackfillLessonsDialog',
  component: BackfillLessonsDialog,
  args: {
    open: true,
    students: mockStudents,
    instructors: mockInstructors,
    onClose: fn(),
    onSubmit: fn(),
  },
};
export default meta;
type Story = StoryObj<typeof BackfillLessonsDialog>;

export const Empty: Story = {
  play: async ({ args }) => {
    const dialog = within(await screen.findByRole('dialog'));
    await expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: /cancel|back|close/i }));
    await expect(args.onClose).toHaveBeenCalled();
    await expect(args.onSubmit).not.toHaveBeenCalled();
  },
};

/** Pressing again without knowing why could record the same lessons twice. */
export const NotRecorded: Story = {
  args: { error: 'Those lessons are already recorded.' },
  play: async () => {
    const dialog = within(await screen.findByRole('dialog'));
    await expect(dialog.getByText('Those lessons are already recorded.')).toBeInTheDocument();
  },
};

import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import type { WorkShift } from '@maple/ts/domain';
import { StaffHoursView } from './StaffHoursView';

const at = new Date('2026-12-12T22:00:00Z');
const shift = (change: Partial<WorkShift>): WorkShift => ({
  id: 'a',
  date: '2026-12-19',
  startTime: '12:00',
  endTime: '16:30',
  kind: 'shop',
  status: 'pending',
  createdAt: at,
  updatedAt: at,
  ...change,
});
const waiting = [
  shift({}),
  shift({ id: 'b', date: '2026-12-16', startTime: '13:00', endTime: '15:00', kind: 'handyman', note: 'Hung shelves' }),
];
const approved = shift({
  id: 'c',
  date: '2026-12-12',
  status: 'approved',
  hourlyRateCents: 1000,
  squareTimecardId: 'TC',
});
const rateCents = { shop: 1100, handyman: 1700 };

/** Money → Staff Hours. Rates here are made up. */
const meta = {
  title: 'Staff Hours/StaffHoursView',
  component: StaffHoursView,
  parameters: { layout: 'padded' },
  args: {
    workShiftsState: { status: 'success', data: { shifts: [...waiting, approved], rateCents } },
    onApprove: fn(async () => undefined),
    onSave: fn(async () => undefined),
    onDelete: fn(async () => undefined),
  },
} satisfies Meta<typeof StaffHoursView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Pay by shift, with the old rate kept on an approved one. */
export const ApproveOne: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/\$49\.50 at \$11\.00\/h/)).toBeVisible();
    await expect(canvas.getByText(/\$34\.00 at \$17\.00\/h/)).toBeVisible();
    await expect(canvas.getByText(/\$45\.00 at \$10\.00\/h/)).toBeVisible();
    await expect(canvas.getByText('In Square')).toBeVisible();

    await userEvent.click(
      canvas.getByRole('button', { name: 'Approve Sat, Dec 19, 12:00 PM to 4:30 PM' })
    );
    await expect(args.onApprove).toHaveBeenCalledTimes(1);
    await expect(args.onApprove).toHaveBeenCalledWith(waiting[0]);
  },
};

/** One refusal is shown and does not stop the others. */
export const ApproveAllWithOneRefused: Story = {
  args: {
    onApprove: fn(async (s: WorkShift) => {
      if (s.id === 'a') throw new Error('Square did not accept this shift: overlaps a timecard');
    }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Approve all 2 (6 h 30 min)' }));
    await expect(await canvas.findByText(/^Sat, Dec 19.*overlaps a timecard$/)).toBeVisible();
    await waitFor(() => expect(args.onApprove).toHaveBeenCalledTimes(2));
  },
};

/** Sent, but Square's answer never came: only approving again is offered. */
export const NoAnswerFromSquare: Story = {
  args: {
    workShiftsState: {
      status: 'success',
      data: { shifts: [shift({ status: 'approving', hourlyRateCents: 1100 })], rateCents },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Approve it again to finish/)).toBeVisible();
    await expect(canvas.queryByRole('button', { name: /^Change / })).toBeNull();
    await expect(canvas.getByRole('button', { name: /^Approve / })).toBeEnabled();
  },
};

/** Lessons have no rate yet: the other shifts can still be approved. */
export const LessonsRateMissing: Story = {
  args: {
    workShiftsState: {
      status: 'success',
      data: {
        shifts: [
          ...waiting,
          shift({ id: 'd', date: '2026-12-17', startTime: '12:00', endTime: '14:00', kind: 'lessons' }),
        ],
        rateCents,
      },
    },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Set the Lessons rate in/)).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Approve Thu, Dec 17, 12:00 PM to 2:00 PM' })
    ).toBeDisabled();
    await userEvent.click(canvas.getByRole('button', { name: 'Approve all 2 (6 h 30 min)' }));
    await waitFor(() => expect(args.onApprove).toHaveBeenCalledTimes(2));
  },
};

export const NotSetUp: Story = {
  args: { workShiftsState: { status: 'success', data: { shifts: waiting } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Set the PIN and pay rates/)).toBeVisible();
    for (const button of canvas.getAllByRole('button', { name: /^Approve / })) {
      await expect(button).toBeDisabled();
    }
  },
};

export const Empty: Story = {
  args: { workShiftsState: { status: 'success', data: { shifts: [], rateCents } } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/^No shifts/)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Add a shift' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toBeVisible());
  },
};

const notEmpty: Story['play'] = async ({ canvasElement }) => {
  await expect(within(canvasElement).queryByText(/^No shifts/)).toBeNull();
};
export const Loading: Story = { args: { workShiftsState: { status: 'loading' } }, play: notEmpty };
export const LoadError: Story = {
  args: { workShiftsState: { status: 'error', error: 'Could not load hours' } },
  play: notEmpty,
};

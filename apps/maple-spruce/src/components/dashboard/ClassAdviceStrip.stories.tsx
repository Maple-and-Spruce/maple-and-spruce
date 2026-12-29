import type { Meta, StoryObj } from '@storybook/react';
import { Box } from '@mui/material';
import { expect, within } from 'storybook/test';
import { ClassAdviceStrip } from './ClassAdviceStrip';
import {
  ADVICE_NOW,
  adviceClasses,
  adviceFollowUps,
  adviceRegistrations,
  adviceSeats,
  fullMonths,
} from './class-advice-fixtures';

/** Home's class calendar advice. Every class and person is invented. */
const meta = {
  component: ClassAdviceStrip,
  title: 'Dashboard/ClassAdviceStrip',
  parameters: { layout: 'padded', nextjs: { appDirectory: true } },
  args: {
    classesState: { status: 'success', data: adviceClasses },
    registrationsState: { status: 'success', data: adviceRegistrations },
    waitlistCountsState: { status: 'success', data: { 'snow-7': 7 } },
    followUpsState: { status: 'success', data: adviceFollowUps },
    now: ADVICE_NOW,
  },
} satisfies Meta<typeof ClassAdviceStrip>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EveryLine: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('listitem')).toHaveLength(4);
    await expect(
      canvas.getByText('February needs 5 more classes by Mon, Jan 11'),
    ).toBeInTheDocument();
    await expect(canvas.getByRole('link', { name: 'Email waitlist' })).toHaveAttribute(
      'href',
      '/classes/waitlist-follow-up',
    );
  },
};

export const Narrow: Story = {
  decorators: [
    (Story) => (
      <Box sx={{ width: 360 }}>
        <Story />
      </Box>
    ),
  ],
  play: async ({ canvasElement }) => {
    const section = canvasElement.querySelector('section') as HTMLElement;
    await expect(section.scrollWidth).toBeLessThanOrEqual(section.clientWidth);
  },
};

export const Quiet: Story = {
  args: {
    classesState: { status: 'success', data: fullMonths([0, 1]) },
    registrationsState: {
      status: 'success',
      data: [4, 9, 12].map((d) => adviceSeats(`m0-${d}`, 6)),
    },
    waitlistCountsState: { status: 'success', data: {} },
    followUpsState: { status: 'idle' },
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('heading')).toBeNull();
    await expect(canvasElement.querySelector('[aria-busy="true"]')).toBeNull();
  },
};

export const Loading: Story = {
  args: { classesState: { status: 'idle' } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[aria-busy="true"]')).not.toBeNull();
    await expect(within(canvasElement).queryByRole('listitem')).toBeNull();
  },
};

export const LoadError: Story = {
  name: 'Error',
  args: { classesState: { status: 'error', error: 'internal' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent('internal');
  },
};

export const WaitlistError: Story = {
  args: { waitlistCountsState: { status: 'error', error: 'internal' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('listitem')).toHaveLength(3);
    await expect(canvas.getByText(/check the class waitlists/)).toBeInTheDocument();
  },
};

import type { Meta, StoryObj } from '@storybook/react';
import { Box } from '@mui/material';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { PlanMonth } from './PlanMonth';
import {
  CALENDAR_NOW,
  planningClasses,
  planningInstructors,
  planningRegistrations,
  studioTime,
} from '../dashboard/class-calendar-fixtures';

/** Planning a month's classes. Every class and person is invented. */
const meta = {
  component: PlanMonth,
  title: 'Classes/PlanMonth',
  parameters: { layout: 'padded', nextjs: { appDirectory: true } },
  args: {
    month: '2027-02',
    classesState: { status: 'success', data: planningClasses },
    registrationsState: { status: 'success', data: planningRegistrations },
    instructorsState: { status: 'success', data: planningInstructors },
    now: CALENDAR_NOW,
    onCreateDraft: fn(async () => undefined),
    onPlanned: fn(async () => true),
  },
} satisfies Meta<typeof PlanMonth>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { level: 1 })).toHaveTextContent('Plan February');
    // One listed and one draft.
    await expect(canvas.getByText('2 of 6 with these')).toBeInTheDocument();
    await expect(
      canvas.getByRole('link', { name: 'Open draft: Heart Basket' })
    ).toHaveAttribute('href', '/classes?edit=basket-feb');
    await expect(canvas.getAllByRole('checkbox')).toHaveLength(3);
    await expect(canvas.getByText('Filled 94% over 2 classes')).toBeInTheDocument();
    await expect(
      canvas.getByText('Sold 8 of 8 seats last time. Tue, Jan 26 has 0 of 8 so far.')
    ).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'Save as drafts' })).toBeDisabled();
  },
};

export const SaveDrafts: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Copper Earrings' }));
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Fabric Pictures' }));
    await expect(canvas.getByText('4 of 6 with these')).toBeInTheDocument();
    // Only staff time is counted: the guest's class adds none.
    await expect(canvas.getByText('Adds 1.5 h of teaching for Ada')).toBeInTheDocument();

    const date = canvas.getByLabelText('Date for Copper Earrings');
    await userEvent.clear(date);
    await expect(canvas.getByRole('button', { name: 'Save as drafts' })).toBeDisabled();
    await userEvent.type(date, '2027-02-10');
    await userEvent.click(canvas.getByRole('button', { name: 'Save as drafts' }));

    await waitFor(() => expect(args.onPlanned).toHaveBeenCalledTimes(1));
    await expect(args.onCreateDraft).toHaveBeenCalledTimes(2);
    await expect(args.onCreateDraft).toHaveBeenCalledWith(
      'copper-2',
      'Copper Earrings',
      studioTime('2027-02-10')
    );
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      '2 drafts saved. Open each one above to publish it. Home will ask about February once more, on Mon, Jan 11, only if it is still short.'
    );
  },
};

export const OneFails: Story = {
  args: {
    onCreateDraft: fn(async (id: string) => {
      if (id === 'copper-2') throw new Error('unavailable');
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Copper Earrings' }));
    await userEvent.click(canvas.getByRole('checkbox', { name: 'First Stained Glass' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Save as drafts' }));
    await expect(await canvas.findByText(/Couldn't save Copper Earrings/)).toBeInTheDocument();
    await expect(canvas.getByText(/1 draft saved/)).toBeInTheDocument();
    // The one that failed is still ticked, the other is not.
    await expect(canvas.getByRole('checkbox', { name: 'Copper Earrings' })).toBeChecked();
    await expect(
      canvas.getByRole('checkbox', { name: 'First Stained Glass' })
    ).not.toBeChecked();
  },
};

export const Narrow: Story = {
  decorators: [
    (Story) => (
      <Box sx={{ width: 340 }}>
        <Story />
      </Box>
    ),
  ],
  play: async ({ canvasElement }) => {
    await expect(canvasElement.scrollWidth).toBeLessThanOrEqual(canvasElement.clientWidth);
  },
};

export const NoIdeas: Story = {
  args: { classesState: { status: 'success', data: [] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('0 of 6 listed')).toBeInTheDocument();
    await expect(
      canvas.getByText('No earlier classes to suggest for February.')
    ).toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { registrationsState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[aria-busy="true"]')).not.toBeNull();
    await expect(within(canvasElement).queryByText(/No earlier classes/)).toBeNull();
  },
};

export const LoadError: Story = {
  name: 'Error',
  args: { classesState: { status: 'error', error: 'internal' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent('internal');
  },
};

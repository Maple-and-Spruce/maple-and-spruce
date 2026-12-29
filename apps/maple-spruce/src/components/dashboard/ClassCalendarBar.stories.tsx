import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { Box } from '@mui/material';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { ClassMonthPlan, RequestState } from '@maple/ts/domain';
import { ClassCalendarBar, type ClassCalendarBarProps } from './ClassCalendarBar';
import { CALENDAR_NOW, classesIn, studioTime, thinWinter } from './class-calendar-fixtures';

/** Saves an answer the way `useClassMonthPlans` does. */
function BarWithState(props: ClassCalendarBarProps) {
  const [plans, setPlans] = useState<RequestState<ClassMonthPlan[]>>(props.plansState);
  return (
    <ClassCalendarBar
      {...props}
      plansState={plans}
      onSetPlan={(plan) => {
        props.onSetPlan(plan);
        setPlans({ status: 'success', data: [{ ...plan, updatedAt: CALENDAR_NOW }] });
      }}
    />
  );
}

/** The class calendar on Home. Every class is invented. */
const meta = {
  component: ClassCalendarBar,
  title: 'Dashboard/ClassCalendarBar',
  parameters: { layout: 'padded', nextjs: { appDirectory: true } },
  render: (args) => <BarWithState {...args} />,
  args: {
    classesState: { status: 'success', data: thinWinter },
    plansState: { status: 'success', data: [] },
    now: CALENDAR_NOW,
    onSetPlan: fn(),
  },
} satisfies Meta<typeof ClassCalendarBar>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TimeToPlan: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'Time to plan February' })
    ).toBeInTheDocument();
    await expect(canvas.getByText(/1 class is listed\..*by Mon, Jan 11/)).toBeInTheDocument();
    await expect(canvas.getByRole('link', { name: 'Plan February' })).toHaveAttribute(
      'href',
      '/classes/plan?month=2027-02'
    );
  },
};

export const ChooseADay: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Choose a day' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Mon, Jan 4' }));
    await expect(args.onSetPlan).toHaveBeenCalledWith({
      month: '2027-02',
      quietUntil: '2027-01-04',
    });
    // One quiet line from here on.
    await expect(canvas.queryByRole('heading')).not.toBeInTheDocument();
    await expect(canvas.getByText(/Planning February on Mon, Jan 4/)).toBeInTheDocument();
  },
};

export const LastReminder: Story = {
  args: {
    classesState: {
      status: 'success',
      data: [...classesIn('2027-01', 6), ...classesIn('2027-02', 4)],
    },
    now: studioTime('2027-01-11', 9),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'February is 2 classes short' })
    ).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: '4 is enough' }));
    await expect(args.onSetPlan).toHaveBeenCalledWith({ month: '2027-02', settled: true });
    await expect(canvas.queryByRole('heading')).not.toBeInTheDocument();
    await expect(canvas.getByText(/4 of 6/)).toBeInTheDocument();
  },
};

export const OrdinaryDay: Story = {
  args: {
    classesState: {
      status: 'success',
      data: [...classesIn('2027-01', 6), ...classesIn('2027-02', 6)],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('heading')).not.toBeInTheDocument();
    await expect(canvas.queryByRole('button')).not.toBeInTheDocument();
    await expect(canvas.getByRole('region', { name: 'Class calendar' })).toHaveTextContent(
      /January\s*6\s*February\s*6/
    );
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
    const card = within(canvasElement).getByRole('region', { name: 'Class calendar' });
    await expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth);
  },
};

export const Loading: Story = {
  args: { plansState: { status: 'idle' } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[aria-busy="true"]')).not.toBeNull();
    await expect(within(canvasElement).queryByText(/February/)).toBeNull();
  },
};

export const LoadError: Story = {
  name: 'Error',
  args: { classesState: { status: 'error', error: 'internal' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent('internal');
  },
};

export const SaveError: Story = {
  args: { saveError: "Couldn't save that. Try again." },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent("Couldn't save that");
    await expect(canvas.getByRole('heading')).toBeInTheDocument();
  },
};

import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { expect, fireEvent, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import {
  addDaysToDateKey,
  studioNow,
  type RequestState,
  type StaffWorkShift,
} from '@maple/ts/domain';
import { MyHoursView, type MyHoursViewProps } from './MyHoursView';

const today = studioNow(new Date()).date;
const yesterday = addDaysToDateKey(today, -1);

const shifts: StaffWorkShift[] = [
  { id: 'a', date: yesterday, startTime: '12:00', endTime: '16:30', kind: 'shop', status: 'pending' },
  {
    id: 'b',
    date: addDaysToDateKey(today, -4),
    startTime: '13:00',
    endTime: '16:15',
    kind: 'handyman',
    note: 'Hung shelves in the back room',
    status: 'approved',
  },
];

/** The `/hours` page, where staff type in their shifts with a PIN. */
const meta = {
  title: 'Staff Hours/MyHoursView',
  component: MyHoursView,
  args: {
    shiftsState: { status: 'success', data: shifts },
    onUnlock: fn(async () => undefined),
    onLock: fn(),
    onSave: fn(async () => undefined),
    onDelete: fn(async () => undefined),
  },
} satisfies Meta<typeof MyHoursView>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Keeps state the way the page's hook does: 482913 is the right PIN. */
function Interactive(args: MyHoursViewProps) {
  const [state, setState] = useState<RequestState<StaffWorkShift[]>>({ status: 'idle' });
  return (
    <MyHoursView
      {...args}
      shiftsState={state}
      onUnlock={async (pin) => {
        await args.onUnlock(pin);
        setState(
          pin === '482913'
            ? { status: 'success', data: [] }
            : { status: 'error', error: 'That PIN is not right.' }
        );
      }}
      onLock={() => setState({ status: 'idle' })}
      onSave={async (shift, id) => {
        await args.onSave(shift, id);
        setState((s) =>
          s.status === 'success'
            ? { status: 'success', data: [...s.data, { ...shift, id: 'new', status: 'pending' }] }
            : s
        );
      }}
    />
  );
}

/** A wrong PIN, the right one, a shift, then Done. */
export const EnterAShift: Story = {
  args: { shiftsState: { status: 'idle' } },
  render: (args) => <Interactive {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText('PIN'), '111222');
    await expect(await canvas.findByText('That PIN is not right.')).toBeVisible();
    await waitFor(() => expect(canvas.getByLabelText('PIN')).toHaveValue(''));

    // The sixth digit submits, and focus stays for the next try.
    await expect(canvas.getByLabelText('PIN')).toHaveFocus();
    await userEvent.keyboard('482913');
    await canvas.findByText('No shifts this pay period or last.');
    await expect(args.onUnlock).toHaveBeenLastCalledWith('482913');

    // Today unless another day is asked for.
    await expect(canvas.getByText(/^Today/)).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Different day' }));
    await expect(canvas.getByLabelText('Date')).toHaveValue('');
    fireEvent.change(canvas.getByLabelText('Date'), { target: { value: yesterday } });

    // Typed loosely, then written out in full.
    await userEvent.type(canvas.getByLabelText('Start'), '12');
    await userEvent.tab();
    await expect(canvas.getByLabelText('Start')).toHaveValue('12:00 PM');
    // Tab opened the End list, which says how long the shift would be.
    await userEvent.click(await screen.findByRole('option', { name: /^2:30 PM\s+\(2 h 30 min\)$/ }));
    await expect(canvas.getByLabelText('End')).toHaveValue('2:30 PM');
    await userEvent.click(canvas.getByRole('button', { name: 'Handyman' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Save shift' }));

    await expect(await canvas.findByText(/^Saved .*12:00 PM to 2:30 PM\.$/)).toBeVisible();
    await expect(args.onSave).toHaveBeenCalledWith(
      { date: yesterday, startTime: '12:00', endTime: '14:30', kind: 'handyman', note: undefined },
      undefined
    );
    // Ready for the next one: today again, times cleared.
    await expect(canvas.getByLabelText('Start')).toHaveValue('');
    await expect(canvas.getByText(/^Today/)).toBeVisible();

    await userEvent.click(canvas.getByRole('button', { name: 'Done' }));
    await expect(canvas.getByLabelText('PIN')).toBeVisible();
  },
};

/** Lessons are hours like any other: no student is asked for. */
export const EnterLessons: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    // The page used to say lessons are added by someone else.
    await expect(canvas.queryByText(/added for you/)).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Lessons' }));
    await userEvent.click(canvas.getByRole('button', { name: 'Different day' }));
    fireEvent.change(canvas.getByLabelText('Date'), { target: { value: yesterday } });
    await userEvent.type(canvas.getByLabelText('Start'), '5');
    await userEvent.tab();
    await userEvent.keyboard('7{Enter}');
    await waitFor(() =>
      expect(args.onSave).toHaveBeenCalledWith({
        date: yesterday,
        startTime: '17:00',
        endTime: '19:00',
        kind: 'lessons',
        note: undefined,
      })
    );
  },
};

/** Keyboard only: type both times and press Enter. */
export const TypeAndPressEnter: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Different day' }));
    fireEvent.change(canvas.getByLabelText('Date'), { target: { value: yesterday } });
    await userEvent.type(canvas.getByLabelText('Start'), '930');
    await userEvent.tab();
    await userEvent.keyboard('1{Enter}');
    await waitFor(() =>
      expect(args.onSave).toHaveBeenCalledWith(
        expect.objectContaining({ startTime: '09:30', endTime: '13:00' })
      )
    );
    await waitFor(() => expect(canvas.getByLabelText('End')).toHaveValue(''));
    await expect(screen.queryByRole('listbox')).toBeNull();
  },
};

/** Waiting shifts can be changed or deleted; approved ones cannot. */
export const WithShifts: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('button', { name: /^Change / })).toHaveLength(1);
    await expect(canvas.getByText('Approved')).toBeVisible();

    await userEvent.click(canvas.getByRole('button', { name: /^Change / }));
    const dialog = within(await screen.findByRole('dialog'));
    await expect(dialog.getByLabelText('End')).toHaveValue('4:30 PM');
    await userEvent.clear(dialog.getByLabelText('End'));
    // Enter saves what was typed.
    await userEvent.type(dialog.getByLabelText('End'), '5{Enter}');
    await waitFor(() =>
      expect(args.onSave).toHaveBeenCalledWith(expect.objectContaining({ endTime: '17:00' }), 'a')
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await userEvent.click(canvas.getByRole('button', { name: /^Delete / }));
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Delete' })
    );
    await waitFor(() => expect(args.onDelete).toHaveBeenCalledWith('a'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  },
};

/** Mistakes are caught before anything is sent; a refusal shows its reason. */
export const Mistakes: Story = {
  args: {
    onSave: fn(async () => {
      throw new Error('These hours overlap a shift from 12:00 PM to 4:30 PM.');
    }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Different day' }));
    await userEvent.type(canvas.getByLabelText('Start'), 'noonish');
    await userEvent.type(canvas.getByLabelText('End'), '11a');
    await userEvent.click(canvas.getByRole('button', { name: 'Save shift' }));
    await expect(canvas.getByText('Pick a date')).toBeVisible();
    await expect(canvas.getByText('Enter a start time')).toBeVisible();
    // What could not be read stays there to fix.
    await expect(canvas.getByLabelText('Start')).toHaveValue('noonish');

    fireEvent.change(canvas.getByLabelText('Date'), { target: { value: yesterday } });
    await userEvent.clear(canvas.getByLabelText('Start'));
    await userEvent.type(canvas.getByLabelText('Start'), '1');
    await userEvent.click(canvas.getByRole('button', { name: 'Save shift' }));
    await expect(canvas.getByText('The end time must be after the start time')).toBeVisible();
    await expect(args.onSave).not.toHaveBeenCalled();

    await userEvent.clear(canvas.getByLabelText('End'));
    await userEvent.type(canvas.getByLabelText('End'), '5{Enter}');
    await expect(await canvas.findByText(/overlap a shift/)).toBeVisible();
    // The time list would cover the message.
    await expect(screen.queryByRole('listbox')).toBeNull();
    // What was typed is still there to fix.
    await expect(canvas.getByLabelText('Start')).toHaveValue('1:00 PM');
  },
};

export const OnAPhone: Story = {
  decorators: [
    (Story) => (
      <div style={{ width: 360 }}>
        <Story />
      </div>
    ),
  ],
};

import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import { StaffHoursSettingsCard } from './StaffHoursSettingsCard';

const teamMembers = [
  { id: 'TM1', name: 'Alder Test' },
  { id: 'TM2', name: 'Wren Test' },
];

/** Settings → Staff hours. People and rates are made up. */
const meta = {
  title: 'Settings/StaffHoursSettingsCard',
  component: StaffHoursSettingsCard,
  parameters: { layout: 'padded' },
  args: {
    settingsState: {
      status: 'success',
      data: {
        hasPin: true,
        settings: { teamMemberId: 'TM1', rateCents: { shop: 1100, handyman: 1700, lessons: 2300 } },
        teamMembers,
      },
    },
    onSave: fn(async () => undefined),
  },
} satisfies Meta<typeof StaffHoursSettingsCard>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Changing a rate leaves the PIN alone. */
export const ChangeARate: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const rate = canvas.getByLabelText('Shop rate');
    await waitFor(() => expect(rate).toHaveValue('11.00'));
    await userEvent.clear(rate);
    await userEvent.type(rate, '12.50');
    await userEvent.click(canvas.getByRole('button', { name: 'Save staff hours settings' }));
    await expect(await canvas.findByText('Saved.')).toBeVisible();
    await expect(args.onSave).toHaveBeenCalledWith({
      teamMemberId: 'TM1',
      rateCents: { shop: 1250, handyman: 1700, lessons: 2300 },
    });
  },
};

/** Saved before lessons had a rate: the field is empty and asks for one. */
export const LessonsRateMissing: Story = {
  args: {
    settingsState: {
      status: 'success',
      data: {
        hasPin: true,
        settings: { teamMemberId: 'TM1', rateCents: { shop: 1100, handyman: 1700 } },
        teamMembers,
      },
    },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByLabelText('Shop rate')).toHaveValue('11.00'));
    await expect(canvas.getByLabelText('Lessons rate')).toHaveValue('');
    const save = canvas.getByRole('button', { name: 'Save staff hours settings' });
    await userEvent.click(save);
    await expect(canvas.getByText('Enter an hourly rate')).toBeVisible();
    await expect(args.onSave).not.toHaveBeenCalled();

    await userEvent.type(canvas.getByLabelText('Lessons rate'), '23');
    await userEvent.click(save);
    await waitFor(() =>
      expect(args.onSave).toHaveBeenCalledWith({
        teamMemberId: 'TM1',
        rateCents: { shop: 1100, handyman: 1700, lessons: 2300 },
      })
    );
  },
};

/** The first time, everything is needed, and an easy PIN is refused. */
export const FirstTime: Story = {
  args: { settingsState: { status: 'success', data: { hasPin: false, teamMembers } } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const save = canvas.getByRole('button', { name: 'Save staff hours settings' });
    await userEvent.click(save);
    await expect(canvas.getByText('Pick who the hours are for')).toBeVisible();
    await expect(canvas.getByText('The PIN must be 6 digits')).toBeVisible();

    await userEvent.click(canvas.getByLabelText('Square team member'));
    await userEvent.click(await screen.findByRole('option', { name: 'Wren Test' }));
    await userEvent.type(canvas.getByLabelText('Shop rate'), '11');
    await userEvent.type(canvas.getByLabelText('Handyman rate'), '17');
    await userEvent.type(canvas.getByLabelText('Lessons rate'), '23');
    await userEvent.type(canvas.getByLabelText('PIN'), '123456');
    await expect(canvas.getByText('Pick a PIN that is harder to guess')).toBeVisible();
    await userEvent.clear(canvas.getByLabelText('PIN'));
    await userEvent.type(canvas.getByLabelText('PIN'), '482913');
    await userEvent.click(save);
    await waitFor(() =>
      expect(args.onSave).toHaveBeenCalledWith({
        teamMemberId: 'TM2',
        rateCents: { shop: 1100, handyman: 1700, lessons: 2300 },
        pin: '482913',
      })
    );
  },
};

export const Loading: Story = { args: { settingsState: { status: 'loading' } } };
export const LoadError: Story = {
  args: { settingsState: { status: 'error', error: 'Could not load staff hours settings' } },
};

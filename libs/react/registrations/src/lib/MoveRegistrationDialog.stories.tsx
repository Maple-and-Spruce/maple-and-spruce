import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Registration } from '@maple/ts/domain';
import type { RegistrationMoveTarget } from '@maple/ts/firebase/api-types';
import { mockRegistrationConfirmed } from '@maple/react/storybook-fixtures';
import { RegistrationDetailDialog } from './RegistrationDetailDialog';

/**
 * Moving a registration to another class, from the registration's own dialog.
 * All people are invented.
 */

const targets: RegistrationMoveTarget[] = [
  {
    classId: 'class-clay',
    name: 'Hand-Built Clay',
    startsAt: new Date('2030-12-07T18:00:00Z'),
    sessionCount: 1,
    priceCents: 9000,
    openSpots: 3,
  },
  {
    classId: 'class-wheel-2',
    name: 'Wheel Pottery',
    startsAt: new Date('2030-12-14T18:00:00Z'),
    sessionCount: 4,
    priceCents: 7500,
    openSpots: 1,
  },
  {
    classId: 'class-glass',
    name: 'Stained Glass',
    startsAt: new Date('2030-12-21T18:00:00Z'),
    sessionCount: 1,
    priceCents: 6000,
    openSpots: 6,
  },
];

const labels: Record<string, string> = {
  'class-001': 'Wheel Pottery (Sat, Nov 9, 2030, 1:00 PM)',
  'class-clay': 'Hand-Built Clay (Sat, Dec 7, 2030, 1:00 PM)',
};

const movedOriginal: Registration = {
  ...mockRegistrationConfirmed,
  status: 'cancelled',
  movedToRegistrationId: 'reg-new',
  movedToClassId: 'class-clay',
  movedAt: new Date('2030-11-12T15:00:00Z'),
  staffNotes: 'Moved to Hand-Built Clay',
};

const meta = {
  component: RegistrationDetailDialog,
  title: 'Registrations/MoveRegistrationDialog',
  args: {
    open: true,
    onClose: fn(),
    registration: mockRegistrationConfirmed,
    className: 'Wheel Pottery',
    historyState: { status: 'success', data: [] },
    onCancel: fn(),
    onUpdateStaffNotes: fn(async () => undefined),
    classLabel: (id: string) => labels[id],
    moveTargetsState: { status: 'success', data: targets },
    onMovePickerOpen: fn(),
    onMove: fn(async () => ({ original: movedOriginal, emailed: true })),
  },
  // The page swaps in the moved registration once the server answers.
  render: function Page(args) {
    const [registration, setRegistration] = useState(args.registration);
    return (
      <RegistrationDetailDialog
        {...args}
        registration={registration}
        onMove={async (id, choice) => {
          const moved = await args.onMove(id, choice);
          setRegistration(moved.original);
          return moved;
        }}
      />
    );
  },
} satisfies Meta<typeof RegistrationDetailDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The dialogs render in a portal, so query the whole document. */
const screen = () => within(document.body);

const openPicker = async (): Promise<void> =>
  userEvent.click(
    await screen().findByRole('button', { name: 'Move to another class' })
  );

const pick = async (name: RegExp): Promise<void> => {
  await openPicker();
  await userEvent.click(await screen().findByRole('button', { name }));
};

/** The classes with room: date, open spots and price, and a search. */
export const Picker: Story = {
  play: async ({ args }) => {
    await openPicker();
    await expect(args.onMovePickerOpen).toHaveBeenCalledWith(true);
    const list = within(
      await screen().findByRole('list', { name: 'Classes with open spots' })
    );
    await expect(
      list.getByText('Sat, Dec 7, 2030, 1:00 PM · 3 spots open · $90.00')
    ).toBeInTheDocument();
    await expect(
      list.getByText('Sat, Dec 14, 2030, 1:00 PM (+3 more) · 1 spot open · $75.00')
    ).toBeInTheDocument();

    const search = screen().getByRole('textbox', { name: 'Search classes' });
    await userEvent.type(search, 'glass');
    await expect(list.queryByText('Hand-Built Clay')).toBeNull();
    await expect(list.getByText('Stained Glass')).toBeInTheDocument();
    await userEvent.type(search, 'xyz');
    await expect(screen().getByText('No class matches that search.')).toBeInTheDocument();
  },
};

/** What will happen, and a price difference as information only. */
export const Confirm: Story = {
  play: async () => {
    await pick(/Hand-Built Clay/);
    const plan = within(await screen().findByRole('list', { name: 'What will happen' }));
    await expect(
      plan.getByText(
        'Jane Doe is taken off Wheel Pottery (Sat, Nov 9, 2030, 1:00 PM), with no refund.'
      )
    ).toBeInTheDocument();
    await expect(
      plan.getByText('A spot is reserved on Hand-Built Clay, Sat, Dec 7, 2030, 1:00 PM.')
    ).toBeInTheDocument();
    await expect(plan.getByText(/The payment of \$79\.50 moves/)).toBeInTheDocument();
    await expect(
      screen().getByText(
        /costs \$15\.00 more \(\$90\.00, and \$75\.00 was paid, both before tax\)\. Nothing is charged or refunded/
      )
    ).toBeInTheDocument();
    await expect(
      screen().getByRole('checkbox', { name: /Email the customer/ })
    ).toBeChecked();
  },
};

/** Two quick clicks send one move; the dialog then says where it went. */
export const Move: Story = {
  play: async ({ args }) => {
    await pick(/Hand-Built Clay/);
    await userEvent.type(
      screen().getByRole('textbox', { name: 'Note (optional)' }),
      'Owes $15'
    );
    const move = screen().getByRole('button', { name: 'Move registration' });
    move.click();
    move.click();
    await expect(
      await screen().findByText('Moved to Hand-Built Clay. The customer was emailed.')
    ).toBeInTheDocument();
    await expect(args.onMove).toHaveBeenCalledTimes(1);
    await expect(args.onMove).toHaveBeenCalledWith('reg-001', {
      targetClassId: 'class-clay',
      emailCustomer: true,
      note: 'Owes $15',
    });
    // The note the move added is in the box, so saving it would not wipe it.
    await waitFor(() =>
      expect(screen().getByRole('textbox', { name: 'Staff notes' })).toHaveValue(
        'Moved to Hand-Built Clay'
      )
    );
    await expect(screen().queryByRole('button', { name: 'Move to another class' })).toBeNull();
    await expect(screen().queryByRole('button', { name: 'Refund' })).toBeNull();
  },
};

/** The server says no (the last seat just went): the reason, and Back. */
export const MoveRefused: Story = {
  args: {
    onMove: fn(async () => {
      throw new Error('That class is full');
    }),
  },
  play: async ({ args }) => {
    await pick(/Stained Glass/);
    await expect(screen().getByText(/costs \$15\.00 less/)).toBeInTheDocument();
    await userEvent.click(screen().getByRole('checkbox', { name: /Email the customer/ }));
    await userEvent.click(screen().getByRole('button', { name: 'Move registration' }));
    await expect(await screen().findByText('That class is full')).toBeInTheDocument();
    await expect(args.onMove).toHaveBeenCalledWith('reg-001', {
      targetClassId: 'class-glass',
      emailCustomer: false,
    });
    await userEvent.click(screen().getByRole('button', { name: 'Back' }));
    await expect(
      await screen().findByRole('list', { name: 'Classes with open spots' })
    ).toBeInTheDocument();
  },
};

/** Several spots move together; a register sale may have no email. */
export const GroupWithoutEmail: Story = {
  args: {
    registration: {
      ...mockRegistrationConfirmed,
      customerEmail: '',
      quantity: 2,
      subtotalCents: 15000,
    },
  },
  play: async () => {
    await pick(/Wheel Pottery/);
    await expect(screen().getByText(/All 2 spots are reserved on Wheel Pottery/)).toBeInTheDocument();
    await expect(screen().getByText('Same price: $150.00 before tax.')).toBeInTheDocument();
    const email = screen().getByRole('checkbox', { name: 'No email address to write to' });
    await expect(email).toBeDisabled();
    await expect(email).not.toBeChecked();
  },
};

/** Loading is not "no classes". */
export const PickerLoading: Story = {
  args: { moveTargetsState: { status: 'loading' } },
  play: async () => {
    await openPicker();
    await expect(await screen().findByLabelText('Loading classes')).toBeInTheDocument();
    await expect(screen().queryByText(/No upcoming class has room/)).toBeNull();
  },
};

export const PickerError: Story = {
  args: { moveTargetsState: { status: 'error', error: 'Failed to load the classes' } },
  play: async () => {
    await openPicker();
    await expect(await screen().findByText('Failed to load the classes')).toBeInTheDocument();
    await expect(screen().queryByText(/No upcoming class has room/)).toBeNull();
  },
};

export const PickerEmpty: Story = {
  args: { moveTargetsState: { status: 'success', data: [] } },
  play: async () => {
    await openPicker();
    await expect(
      await screen().findByText('No upcoming class has room for this registration.')
    ).toBeInTheDocument();
  },
};

/** The original, later: "moved", with a link, and nothing to refund here. */
export const MovedAway: Story = {
  args: {
    registration: movedOriginal,
    historyState: {
      status: 'success',
      data: [
        {
          id: 'a1',
          type: 'moved-to',
          at: new Date('2030-11-12T15:00:00Z'),
          actorEmail: 'staff@example.com',
          otherClassLabel: labels['class-clay'],
        },
      ],
    },
  },
  play: async () => {
    await expect(await screen().findByText('moved')).toBeInTheDocument();
    await expect(
      screen().getByRole('link', { name: labels['class-clay'] })
    ).toHaveAttribute('href', '/classes/class-clay/roster?registration=reg-new');
    await expect(
      screen().getByText(`Moved to ${labels['class-clay']}, no refund`)
    ).toBeInTheDocument();
    await expect(screen().queryByRole('button', { name: 'Refund' })).toBeNull();
    await expect(screen().queryByRole('button', { name: 'Move to another class' })).toBeNull();
  },
};

/** The new one links back, even before the class names have loaded. */
export const MovedHere: Story = {
  args: {
    registration: {
      ...mockRegistrationConfirmed,
      movedFromRegistrationId: 'reg-old',
      movedFromClassId: 'class-gone',
    },
  },
  play: async () => {
    await expect(
      await screen().findByRole('link', { name: 'another class' })
    ).toHaveAttribute('href', '/classes/class-gone/roster?registration=reg-old');
    await expect(screen().getByText('confirmed')).toBeInTheDocument();
  },
};

/** Private group hours are not moved here. */
export const PrivateHourHasNoMove: Story = {
  args: {
    registration: {
      ...mockRegistrationConfirmed,
      slotStart: new Date('2030-12-07T18:00:00Z'),
    },
  },
  play: async () => {
    await expect(
      await screen().findByRole('button', { name: 'Cancel Registration' })
    ).toBeInTheDocument();
    await expect(screen().queryByRole('button', { name: 'Move to another class' })).toBeNull();
  },
};

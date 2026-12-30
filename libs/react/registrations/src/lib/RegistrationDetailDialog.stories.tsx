import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Registration, RegistrationActivity } from '@maple/ts/domain';
import { mockRegistrationConfirmed } from '@maple/react/storybook-fixtures';
import { RegistrationDetailDialog } from './RegistrationDetailDialog';

/**
 * Cancelling a registration, and what happens to the money (#144), and the
 * customer's note beside staff's own (#326). All people are invented.
 */

/** A POS registration whose sale Square refunded in part, flagged to check. */
const flaggedPosRegistration: Registration = {
  ...mockRegistrationConfirmed,
  id: 'reg-pos-1',
  source: 'pos',
  pricePaidCents: 6360,
  refundReviewAt: new Date('2026-10-15T15:00:00Z'),
  refundReviewAmountCents: 2000,
  refundReviewId: 'rf-1',
};

const meta = {
  component: RegistrationDetailDialog,
  title: 'Registrations/RegistrationDetailDialog',
  args: {
    open: true,
    onClose: fn(),
    registration: mockRegistrationConfirmed,
    className: 'Wheel Pottery',
    historyState: { status: 'success', data: [] },
    onCancel: fn(async (id: string) => ({
      registration: { ...mockRegistrationConfirmed, id, status: 'refunded' as const },
    })),
    onUpdateStaffNotes: fn(async () => undefined),
    // Moving to another class has its own stories: MoveRegistrationDialog.
    classLabel: () => 'Wheel Pottery',
    moveTargetsState: { status: 'idle' },
    onMovePickerOpen: fn(),
    onMove: fn(),
  },
} satisfies Meta<typeof RegistrationDetailDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The dialog renders in a portal, so query the whole document. */
const screen = () => within(document.body);

async function openCancel(): Promise<void> {
  await userEvent.click(
    await screen().findByRole('button', { name: 'Cancel Registration' })
  );
}

/** The customer ticked "Add me to your mailing list" at checkout. */
export const AskedForNewClassEmails: Story = {
  args: { registration: { ...mockRegistrationConfirmed, marketingOptIn: true } },
  play: async () => {
    await expect(
      await screen().findByText('Asked to join the mailing list')
    ).toBeInTheDocument();
  },
};

/** A paid registration defaults to refunding through Square. */
export const RefundByDefault: Story = {
  play: async ({ args }) => {
    await openCancel();
    await expect(
      screen().getByRole('radio', { name: 'Issue a refund' })
    ).toBeChecked();
    await userEvent.click(screen().getByRole('button', { name: 'Confirm Cancel' }));
    await waitFor(() =>
      expect(args.onCancel).toHaveBeenCalledWith('reg-001', true, false)
    );
  },
};

/** Full is the default amount, and says how much. */
export const FullRefundByDefault: Story = {
  play: async () => {
    await openCancel();
    await expect(
      screen().getByRole('radio', { name: 'Full: $79.50' })
    ).toBeChecked();
  },
};

/** Half of what was paid, in one click. */
export const HalfRefund: Story = {
  args: {
    onCancel: fn(async (id: string) => ({
      registration: { ...mockRegistrationConfirmed, id, status: 'cancelled' as const },
      refundId: 'rf-half',
    })),
  },
  play: async ({ args }) => {
    await openCancel();
    await userEvent.click(screen().getByRole('radio', { name: 'Half: $39.75' }));
    await userEvent.click(screen().getByRole('button', { name: 'Confirm Cancel' }));
    await waitFor(() =>
      expect(args.onCancel).toHaveBeenCalledWith('reg-001', true, false, 3975)
    );
    await expect(
      await screen().findByText('Registration cancelled and $39.75 refunded (rf-half)')
    ).toBeInTheDocument();
  },
};

/** Any other amount, checked against what is left before it is sent. */
export const OtherAmountRefund: Story = {
  play: async ({ args }) => {
    await openCancel();
    await userEvent.click(screen().getByRole('radio', { name: 'Other amount' }));
    const confirm = screen().getByRole('button', { name: 'Confirm Cancel' });
    // Nothing typed yet.
    await expect(confirm).toBeDisabled();

    const amount = screen().getByRole('textbox', { name: 'Refund amount' });
    await userEvent.type(amount, '100');
    await expect(
      await screen().findByText('Refund amount cannot be more than $79.50')
    ).toBeInTheDocument();
    await expect(confirm).toBeDisabled();

    await userEvent.clear(amount);
    await userEvent.type(amount, 'abc');
    await expect(await screen().findByText('Enter an amount like 39.75')).toBeInTheDocument();

    await userEvent.clear(amount);
    await userEvent.type(amount, '20');
    await expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    await waitFor(() =>
      expect(args.onCancel).toHaveBeenCalledWith('reg-001', true, false, 2000)
    );
  },
};

/** Typing in the whole amount is a full refund, not a partial one. */
export const OtherAmountIsEverything: Story = {
  play: async ({ args }) => {
    await openCancel();
    await userEvent.click(screen().getByRole('radio', { name: 'Other amount' }));
    await userEvent.type(
      screen().getByRole('textbox', { name: 'Refund amount' }),
      '79.50'
    );
    await userEvent.click(screen().getByRole('button', { name: 'Confirm Cancel' }));
    await waitFor(() =>
      expect(args.onCancel).toHaveBeenCalledWith('reg-001', true, false)
    );
  },
};

/** Part already went back: the rest can still be refunded. */
export const RefundRestAfterHalf: Story = {
  args: {
    registration: {
      ...mockRegistrationConfirmed,
      status: 'cancelled',
      refundedAmountCents: 3975,
    },
  },
  play: async () => {
    await userEvent.click(await screen().findByRole('button', { name: 'Refund' }));
    await expect(
      await screen().findByText(
        'This registration is cancelled. $39.75 of $79.50 has been refunded.'
      )
    ).toBeInTheDocument();
    await expect(screen().getByRole('radio', { name: 'Full: $39.75' })).toBeChecked();
  },
};

/** Recording a refund made in the Square dashboard: no second refund. */
export const AlreadyRefundedInSquare: Story = {
  play: async ({ args }) => {
    await openCancel();
    await userEvent.click(
      screen().getByRole('radio', { name: /Already refunded in Square/ })
    );
    await userEvent.click(screen().getByRole('button', { name: 'Confirm Cancel' }));
    await waitFor(() =>
      expect(args.onCancel).toHaveBeenCalledWith('reg-001', false, true)
    );
    await expect(
      await screen().findByText('Registration cancelled and recorded as refunded in Square')
    ).toBeInTheDocument();
  },
};

/** A flagged refund preselects "already refunded" and shows its amount. */
export const FlaggedRefund: Story = {
  args: { registration: flaggedPosRegistration },
  play: async ({ args }) => {
    await expect(
      await screen().findByText(/Square refunded \$20\.00 on a sale that included this class/)
    ).toBeInTheDocument();
    await openCancel();
    const already = screen().getByRole('radio', {
      name: "Already refunded in Square (don't refund again): record $20.00",
    });
    await expect(already).toBeChecked();
    await userEvent.click(screen().getByRole('button', { name: 'Confirm Cancel' }));
    await waitFor(() =>
      expect(args.onCancel).toHaveBeenCalledWith('reg-pos-1', false, true)
    );
  },
};

/** Cancelling with no refund at all. */
export const NoRefund: Story = {
  play: async ({ args }) => {
    await openCancel();
    await userEvent.click(screen().getByRole('radio', { name: 'Cancel without a refund' }));
    await userEvent.click(screen().getByRole('button', { name: 'Confirm Cancel' }));
    await waitFor(() =>
      expect(args.onCancel).toHaveBeenCalledWith('reg-001', false, false)
    );
  },
};

const cancelledRegistration: Registration = {
  ...mockRegistrationConfirmed,
  status: 'cancelled',
};

const history: RegistrationActivity[] = [
  {
    id: 'a3',
    type: 'refunded-in-square',
    at: new Date('2026-12-03T15:00:00Z'),
    amountCents: 7950,
  },
  {
    id: 'a2',
    type: 'refund-failed',
    at: new Date('2026-12-02T15:00:00Z'),
    actorEmail: 'staff@example.com',
    error: 'Square is unavailable',
  },
  {
    id: 'a1',
    type: 'cancelled',
    at: new Date('2026-12-01T15:00:00Z'),
    actorEmail: 'staff@example.com',
    fromStatus: 'confirmed',
    toStatus: 'cancelled',
  },
];

/** Cancelled without a refund: the money can still be sent back. */
export const RefundAfterCancelling: Story = {
  args: {
    registration: cancelledRegistration,
    historyState: { status: 'success', data: [history[2]] },
    onCancel: fn(async () => ({
      registration: { ...cancelledRegistration, status: 'refunded' as const },
      refundId: 'rf-9',
    })),
  },
  play: async ({ args }) => {
    await userEvent.click(await screen().findByRole('button', { name: 'Refund' }));
    await expect(
      screen().getByRole('radio', { name: 'Issue a refund' })
    ).toBeChecked();
    await expect(
      screen().queryByRole('radio', { name: 'Cancel without a refund' })
    ).toBeNull();
    await userEvent.click(screen().getByRole('button', { name: 'Confirm Refund' }));
    await waitFor(() =>
      expect(args.onCancel).toHaveBeenCalledWith('reg-001', true, false)
    );
    await expect(await screen().findByText('Refund issued (rf-9)')).toBeInTheDocument();
  },
};

/** Opening the refund shows the choices before anything is sent. */
export const RefundAfterCancellingConfirm: Story = {
  args: RefundAfterCancelling.args,
  play: async () => {
    await userEvent.click(await screen().findByRole('button', { name: 'Refund' }));
    await expect(
      await screen().findByText('This registration is cancelled but was not refunded.')
    ).toBeInTheDocument();
  },
};

/** A refund Square refuses says why and can be tried again. */
export const RefundAfterCancellingFails: Story = {
  args: {
    registration: cancelledRegistration,
    onCancel: fn(async () => {
      throw new Error('Square is unavailable');
    }),
  },
  play: async () => {
    await userEvent.click(await screen().findByRole('button', { name: 'Refund' }));
    await userEvent.click(screen().getByRole('button', { name: 'Confirm Refund' }));
    await expect(await screen().findByText('Square is unavailable')).toBeInTheDocument();
    await expect(screen().getByRole('button', { name: 'Confirm Refund' })).toBeEnabled();
  },
};

/** Nothing was paid, so there is nothing to refund. */
export const CancelledUnpaid: Story = {
  args: {
    registration: { ...cancelledRegistration, squarePaymentId: undefined },
  },
  play: async () => {
    await expect(await screen().findByText(/No record of who did this/)).toBeInTheDocument();
    await expect(screen().queryByRole('button', { name: 'Refund' })).toBeNull();
  },
};

/** Who did what, what went wrong, and what Square reported by itself. */
export const History: Story = {
  args: {
    registration: { ...cancelledRegistration, status: 'refunded' },
    historyState: { status: 'success', data: history },
  },
  play: async () => {
    const list = within(await screen().findByRole('list', { name: 'History' }));
    await expect(list.getByText('Cancelled without a refund')).toBeInTheDocument();
    await expect(list.getByText('Square is unavailable')).toBeInTheDocument();
    await expect(list.getByText('Square reported a refund of $79.50')).toBeInTheDocument();
    await expect(list.getAllByText(/staff@example\.com/)).toHaveLength(2);
    await expect(screen().queryByRole('button', { name: 'Refund' })).toBeNull();
  },
};

/** Loading is not "nothing happened". */
/** Cancelled on the website: the reason the customer picked. */
export const CustomerReason: Story = {
  args: {
    registration: {
      ...cancelledRegistration,
      status: 'refunded',
      cancellationReason: 'schedule-conflict',
    },
  },
  play: async () => {
    await expect(
      await screen().findByText(/reason: I can't make that date or time/)
    ).toBeInTheDocument();
  },
};

export const HistoryLoading: Story = {
  args: { historyState: { status: 'loading' } },
  play: async () => {
    await expect(await screen().findByLabelText('Loading history')).toBeInTheDocument();
    await expect(screen().queryByText('No cancellations or refunds.')).toBeNull();
  },
};

export const HistoryError: Story = {
  args: { historyState: { status: 'error', error: 'Failed to load the history' } },
  play: async () => {
    await expect(await screen().findByText('Failed to load the history')).toBeInTheDocument();
    await expect(screen().queryByText('No cancellations or refunds.')).toBeNull();
  },
};

/** A private-hours booking shows its hour and the group's size, not "1 spot". */
export const PrivateHourBooking: Story = {
  args: {
    registration: {
      ...mockRegistrationConfirmed,
      slotStart: new Date('2030-12-07T18:00:00Z'),
      groupSize: 8,
    },
  },
  play: async () => {
    await waitFor(() => expect(screen().getByText('Hour')).toBeInTheDocument());
    expect(screen().getByText('Sat, Dec 7, 1:00 PM')).toBeInTheDocument();
    expect(screen().getByText('about 8 people')).toBeInTheDocument();
    expect(screen().queryByText(/1 spot/)).toBeNull();
  },
};

/** The customer's note is read-only; staff write their own beside it (#326). */
export const StaffNotes: Story = {
  args: {
    registration: {
      ...mockRegistrationConfirmed,
      notes: 'Left-handed, could I sit at the end of the bench?',
    },
  },
  play: async ({ args }) => {
    await expect(await screen().findByText('Customer note')).toBeInTheDocument();
    await expect(
      screen().getByText('Left-handed, could I sit at the end of the bench?')
    ).toBeInTheDocument();
    // Nothing to save until something is typed.
    const save = screen().getByRole('button', { name: 'Save staff notes' });
    await expect(save).toBeDisabled();

    const box = screen().getByRole('textbox', { name: 'Staff notes' });
    await userEvent.type(box, '  Called, end seat is saved  ');
    await expect(save).toBeEnabled();
    await userEvent.click(save);
    await waitFor(() =>
      expect(args.onUpdateStaffNotes).toHaveBeenCalledWith(
        'reg-001',
        'Called, end seat is saved'
      )
    );
  },
};

/** A save that fails says so and keeps what was typed. */
export const StaffNotesSaveFails: Story = {
  args: {
    registration: {
      ...mockRegistrationConfirmed,
      notes: undefined,
      staffNotes: 'Paid at the desk',
    },
    onUpdateStaffNotes: fn(async () => {
      throw new Error('Network down');
    }),
  },
  play: async () => {
    const box = await screen().findByRole('textbox', { name: 'Staff notes' });
    await expect(box).toHaveValue('Paid at the desk');
    // No customer note: no empty heading for it.
    await expect(screen().queryByText('Customer note')).toBeNull();
    await userEvent.type(box, ', receipt emailed');
    await userEvent.click(screen().getByRole('button', { name: 'Save staff notes' }));
    await expect(await screen().findByText('Network down')).toBeInTheDocument();
    await expect(box).toHaveValue('Paid at the desk, receipt emailed');
  },
};

/** A gift that may still be a surprise: staff are told not to spoil it. */
export const Gift: Story = {
  args: {
    registration: {
      ...mockRegistrationConfirmed,
      gift: { recipientName: 'Olive Thompson', sendTo: 'buyer' },
    },
  },
  play: async () => {
    const dialog = within(await within(document.body).findByRole('dialog'));
    const gift = within(dialog.getByRole('region', { name: 'Gift' }));
    await expect(gift.getByText('Olive Thompson')).toBeInTheDocument();
    await expect(gift.getByText(/It may be a surprise/)).toBeInTheDocument();
    await expect(dialog.getByText('Bought by')).toBeInTheDocument();
  },
};

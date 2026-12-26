import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, screen, userEvent, within } from 'storybook/test';
import { FailedChargePanel } from './FailedChargePanel';

const REASON = 'Insufficient funds. Please try a different payment method.';

const meta: Meta<typeof FailedChargePanel> = {
  title: 'Lessons/FailedChargePanel',
  component: FailedChargePanel,
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 560 }}>
        <Story />
      </div>
    ),
  ],
  args: {
    charge: { amountCents: 14000, status: 'failed', failure: 'declined', lastError: REASON },
    lessonDates: ['2026-10-06T20:00:00Z', '2026-10-13T20:00:00Z'].map((d) => new Date(d)),
    now: new Date('2026-10-01T12:00:00Z'),
    cardLabel: 'Visa ••4242',
    invoiceCents: 14000,
    busy: false,
    onTryAgain: fn(),
    onInvoiceInstead: fn(),
    onCheckAgain: fn(),
    onChangeCard: fn(),
  },
};
export default meta;
type Story = StoryObj<typeof FailedChargePanel>;

/** Declined: say why, and retry only after a second press. */
export const Declined: Story = {
  args: { error: `The charge did not go through: The card was declined: ${REASON}` },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('The card was declined')).toBeInTheDocument();
    await expect(
      canvas.getByText(/\$140\.00 for Oct 6 and Oct 13 was not taken\. The lessons are still booked\./)
    ).toBeInTheDocument();
    // The reason once, not again from the page's own error.
    await expect(canvas.getAllByText(new RegExp(REASON))).toHaveLength(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Try again on Visa ••4242' }));
    await expect(args.onTryAgain).not.toHaveBeenCalled();
    await userEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Charge $140.00' })
    );
    await expect(args.onTryAgain).toHaveBeenCalledTimes(1);
  },
};

export const InvoiceInstead: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Use a different card' }));
    await expect(args.onChangeCard).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Send an invoice instead' }));
    const dialog = within(await screen.findByRole('dialog'));
    await expect(dialog.getByText(/cancels the card charge/)).toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Send invoice' }));
    await expect(args.onInvoiceInstead).toHaveBeenCalledTimes(1);
  },
};

/** An inactive student is not charged, but can still be sent an invoice (#106). */
export const InactiveStudent: Story = {
  args: {
    chargeBlocked:
      'This student is inactive, so the card cannot be charged. Set them to active in Settings first.',
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/This student is inactive/)).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: /Try again/ })).toBeDisabled();
    await expect(
      canvas.getByRole('button', { name: 'Send an invoice instead' })
    ).toBeEnabled();
  },
};

/** No answer from Square: the money may have moved, so no invoice is offered. */
export const NotConfirmed: Story = {
  args: {
    charge: { amountCents: 14000, status: 'failed', failure: 'unknown', lastError: 'socket hang up' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('This payment was not confirmed')).toBeInTheDocument();
    await expect(canvas.getByText(/it cannot charge twice/)).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: /Try again/ })).toBeEnabled();
    await expect(canvas.queryByRole('button', { name: /invoice/i })).not.toBeInTheDocument();
    await expect(canvas.queryByRole('button', { name: /different card/i })).not.toBeInTheDocument();
  },
};

export const StillProcessing: Story = {
  args: { charge: { amountCents: 14000, status: 'charging' } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Do not charge it again/)).toBeInTheDocument();
    await expect(canvas.queryByRole('button', { name: /Try again/ })).not.toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Check again' }));
    await expect(args.onCheckAgain).toHaveBeenCalledTimes(1);
  },
};

/** Something else went wrong while settling it: that is shown as well. */
export const NoCardAndAnotherError: Story = {
  args: { cardLabel: undefined, invoiceCents: 0, error: 'That charge is already being taken.' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No card on file.')).toBeInTheDocument();
    await expect(canvas.getByText('That charge is already being taken.')).toBeInTheDocument();
    await expect(canvas.queryByRole('button', { name: /invoice/i })).not.toBeInTheDocument();
  },
};

import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, screen, userEvent, waitFor } from 'storybook/test';
import type { RecordClassInstructorPaymentResponse } from '@maple/ts/firebase/api-types';
import {
  mockPreviewSecondClassOwed,
  mockStatementSecondClass,
} from '@maple/react/storybook-fixtures';
import { RecordPaymentDialog } from './RecordPaymentDialog';

const REQUEST_ID = '0f3b1c52-7a51-4c1e-9d7a-2f6f0c1b9e11';

const recorded: RecordClassInstructorPaymentResponse = {
  outcome: 'recorded',
  statement: mockStatementSecondClass,
  email: 'queued',
};

const meta = {
  component: RecordPaymentDialog,
  title: 'Payouts/RecordPaymentDialog',
  args: {
    payment: { preview: mockPreviewSecondClassOwed, requestId: REQUEST_ID },
    onClose: fn(),
    onSubmit: fn(async () => recorded),
  },
} satisfies Meta<typeof RecordPaymentDialog>;

export default meta;
type Story = StoryObj<typeof RecordPaymentDialog>;

const submitButton = () => screen.findByRole('button', { name: 'Record payment' });

export const Open: Story = {
  play: async () => {
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('Fern Alder, classes held Nov 21, 2026: $390.00');
    expect(dialog).toHaveTextContent('Goes to fern.alder@example.com.');
    expect(screen.getByRole('combobox', { name: 'Paid with' })).toHaveTextContent('Square Payroll');
    expect(screen.getByRole('checkbox', { name: 'Email them a summary' })).toBeChecked();
  },
};

/** The defaults are enough: one press records it, with the amount shown. */
export const RecordsInOneStep: Story = {
  play: async ({ args }) => {
    const date = await screen.findByLabelText('Paid on');
    await userEvent.clear(date);
    await userEvent.type(date, '2026-11-22');
    await userEvent.click(await submitButton());
    await waitFor(() =>
      expect(args.onSubmit).toHaveBeenCalledWith({
        requestId: REQUEST_ID,
        instructorId: 'instructor-fern',
        expectedTotalCents: 39000,
        paidOn: '2026-11-22',
        paymentMethod: 'payroll',
        paymentReference: undefined,
        emailInstructor: true,
      })
    );
    await waitFor(() => expect(args.onClose).toHaveBeenCalled());
  },
};

export const WithoutTheEmail: Story = {
  play: async ({ args }) => {
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Email them a summary' }));
    await userEvent.click(await submitButton());
    await waitFor(() =>
      expect(args.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ emailInstructor: false }))
    );
  },
};

export const DoubleClickRecordsOnce: Story = {
  args: {
    onSubmit: fn(
      () =>
        new Promise<RecordClassInstructorPaymentResponse>((resolve) =>
          setTimeout(() => resolve(recorded), 50)
        )
    ),
  },
  play: async ({ args }) => {
    const button = await submitButton();
    await userEvent.dblClick(button).catch(() => undefined);
    await waitFor(() => expect(args.onClose).toHaveBeenCalled());
    expect(args.onSubmit).toHaveBeenCalledTimes(1);
  },
};

/** The old amount can't be sent again: the only way on is back to the page. */
export const TheAmountChanged: Story = {
  args: {
    onSubmit: fn(
      async (): Promise<RecordClassInstructorPaymentResponse> => ({
        outcome: 'amount-changed',
        totalOwedCents: 34125,
      })
    ),
  },
  play: async ({ args }) => {
    await userEvent.click(await submitButton());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Nothing was recorded. The amount owed changed from $390.00 to $341.25'
    );
    expect(screen.queryByRole('button', { name: 'Record payment' })).toBeNull();
    expect(args.onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(args.onClose).toHaveBeenCalled();
  },
};

export const ShowsAFailure: Story = {
  args: {
    onSubmit: fn(async () => {
      throw new Error('Network unavailable');
    }),
  },
  play: async ({ args }) => {
    await userEvent.click(await submitButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Network unavailable');
    expect(await submitButton()).toBeEnabled();
    expect(args.onClose).not.toHaveBeenCalled();
  },
};

export const Closed: Story = {
  args: { payment: null },
  play: async () => {
    expect(screen.queryByRole('dialog')).toBeNull();
  },
};

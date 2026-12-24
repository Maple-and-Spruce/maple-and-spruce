import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, screen, userEvent, waitFor, within } from 'storybook/test';
import type { WaitlistFollowUp, WaitlistOffer } from '@maple/ts/domain';
import { WaitlistFollowUpList } from './WaitlistFollowUpList';

/** Every person and class here is invented. */
const offer = (classId: string, name: string, when: string): WaitlistOffer => ({
  classId,
  name,
  when,
  price: '$120',
  url: `https://example.com/classes/${classId}`,
});
const january = offer('jan', 'Stained Glass Studio Series: January', 'Jan 13, Jan 20 · 6:00 PM');
const february = offer('feb', 'Stained Glass Studio Series: February', 'Feb 10, Feb 17 · 6:00 PM');

const studio: WaitlistFollowUp = {
  categoryId: 'studio',
  categoryName: 'Stained Glass Studio Series',
  openClasses: [january, february],
  people: [
    {
      email: 'robin@example.com',
      waitedFor: 'Stained Glass Studio Series: May',
      joinedAt: '2026-05-20T16:00:00.000Z',
      offers: [january, february],
      signups: [{ classId: 'may', id: 'robin@example.com' }],
    },
    {
      email: 'olive@example.com',
      waitedFor: 'Stained Glass Studio Series: May',
      joinedAt: '2026-05-18T16:00:00.000Z',
      offers: [january, february],
      signups: [{ classId: 'may', id: 'olive@example.com' }],
    },
  ],
  latestSignupAt: '2026-05-20T16:00:00.000Z',
  latestClassAt: '2026-12-01T16:00:00.000Z',
};
const macrame: WaitlistFollowUp = {
  ...studio,
  categoryId: 'macrame',
  categoryName: 'Micro Macrame TryIt',
  openClasses: [offer('mac', 'Micro Macrame Bracelets', 'Jan 24 · 1:00 PM')],
  people: [{ ...studio.people[0], email: 'sam@example.com', waitedFor: 'Macrame Bracelets' }],
};

const meta = {
  component: WaitlistFollowUpList,
  title: 'Classes/WaitlistFollowUpList',
  parameters: { layout: 'padded' },
  args: {
    followUpsState: { status: 'success', data: [studio, macrame] },
    canSend: true,
    onSend: fn(async () => ({ sent: 1, skipped: 0, failed: 0 })),
  },
} satisfies Meta<typeof WaitlistFollowUpList>;

export default meta;
type Story = StoryObj<typeof meta>;

const EMPTY = 'No one to follow up with right now.';

export const Data: Story = {};

/** Untick one person, read the email, send it to the other. */
export const ReviewAndSend: Story = {
  play: async ({ canvasElement, args }) => {
    const card = within(
      within(canvasElement).getByRole('region', { name: 'Stained Glass Studio Series' })
    );
    await userEvent.click(card.getByRole('checkbox', { name: /robin@example.com/ }));
    await userEvent.click(card.getByRole('button', { name: 'Review email' }));

    const dialog = within(await screen.findByRole('dialog', { name: 'Email 1 person' }));
    await expect(dialog.getByText('Open spots: Stained Glass Studio Series')).toBeInTheDocument();
    await expect(
      dialog.getByText(/You joined the waitlist for Stained Glass Studio Series: May\./)
    ).toBeInTheDocument();
    await expect(args.onSend).not.toHaveBeenCalled();

    await userEvent.click(dialog.getByRole('button', { name: 'Send to 1 person' }));
    await expect(args.onSend).toHaveBeenCalledWith('studio', ['olive@example.com']);
    await expect(await screen.findByText('Emailed 1 person.')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  },
};

export const Review: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getAllByRole('button', { name: 'Review email' })[0]
    );
    await expect(await screen.findByRole('dialog', { name: 'Email 2 people' })).toBeInTheDocument();
  },
};

/** A failed send keeps the dialog open and says so. */
export const SendFails: Story = {
  args: {
    onSend: fn(async () => {
      throw new Error('Network down');
    }),
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getAllByRole('button', { name: 'Review email' })[0]
    );
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.click(dialog.getByRole('button', { name: 'Send to 2 people' }));
    await expect(await dialog.findByRole('alert')).toBeInTheDocument();
    await expect(dialog.getByRole('button', { name: 'Send to 2 people' })).toBeEnabled();
  },
};

export const SomeSkippedAndFailed: Story = {
  args: { onSend: fn(async () => ({ sent: 0, skipped: 1, failed: 1 })) },
  play: async ({ canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getAllByRole('button', { name: 'Review email' })[0]
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Send to 2 people' }));
    await expect(await screen.findByText(/Skipped 1: already emailed or booked/)).toBeInTheDocument();
    await expect(screen.getByText(/1 could not be sent and are still on the list/)).toBeInTheDocument();
  },
};

export const NobodyTicked: Story = {
  args: { followUpsState: { status: 'success', data: [macrame] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('checkbox'));
    await expect(canvas.getByRole('button', { name: 'Review email' })).toBeDisabled();
  },
};

export const ClerkCanOnlyLook: Story = {
  args: { canSend: false, followUpsState: { status: 'success', data: [macrame] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Review email' })).toBeDisabled();
    await expect(canvas.getByText('Only an admin can send this.')).toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { followUpsState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText('Loading waitlist follow-ups')).toBeInTheDocument();
    await expect(canvas.queryByText(EMPTY)).not.toBeInTheDocument();
  },
};

export const LoadError: Story = {
  args: { followUpsState: { status: 'error', error: 'Failed to load the waitlist follow-ups' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Failed to load');
    await expect(canvas.queryByText(EMPTY)).not.toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { followUpsState: { status: 'success', data: [] } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(EMPTY)).toBeInTheDocument();
  },
};

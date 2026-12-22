import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { Payout } from '@maple/ts/domain';
import { ArtistPayoutsTable } from './ArtistPayoutsTable';

const payout = (id: string, over: Partial<Payout>): Payout => ({
  id,
  artistId: 'artist-1',
  periodStart: new Date(2026, 8, 1),
  periodEnd: new Date(2026, 8, 30),
  saleCount: 2,
  totalSales: 1250,
  totalCommission: 500,
  amountOwed: 750,
  status: 'pending',
  saleIds: [],
  createdAt: new Date(2026, 9, 1),
  updatedAt: new Date(2026, 9, 1),
  ...over,
});

const september = payout('september', {});
const october = payout('october', {
  artistId: 'artist-2',
  periodStart: new Date(2026, 9, 1),
  periodEnd: new Date(2026, 9, 31),
  amountOwed: 90,
  status: 'paid',
});

const meta = {
  component: ArtistPayoutsTable,
  title: 'Payouts/ArtistPayoutsTable',
  parameters: { layout: 'padded' },
  args: {
    payoutsState: { status: 'success', data: [september, october] },
    artistNames: new Map([
      ['artist-1', 'Willow Test'],
      ['artist-2', 'Ash Test'],
    ]),
    onMarkPaid: fn(),
  },
} satisfies Meta<typeof ArtistPayoutsTable>;

export default meta;
type Story = StoryObj<typeof ArtistPayoutsTable>;

/** Newest period first. Only a payout still owed can be marked paid. */
export const MarkOnePaid: Story = {
  play: async ({ canvas, args }) => {
    const rows = canvas.getAllByRole('row').slice(1);
    await expect(within(rows[0]).getByText('Ash Test')).toBeInTheDocument();
    await expect(within(rows[0]).queryByRole('button')).not.toBeInTheDocument();
    await expect(within(rows[1]).getByText('$1,250.00')).toBeInTheDocument();
    await userEvent.click(within(rows[1]).getByRole('button', { name: 'Mark Paid' }));
    await expect(args.onMarkPaid).toHaveBeenCalledTimes(1);
    await expect(args.onMarkPaid).toHaveBeenCalledWith(september);
  },
};

/** Amounts sort as numbers: as text, 90 would come after 750. */
export const SortByAmountOwed: Story = {
  play: async ({ canvas }) => {
    const header = canvas.getByRole('columnheader', { name: 'Owed' });
    await userEvent.click(within(header).getByRole('button'));
    const first = header.getAttribute('aria-sort');
    const firstRow = canvas.getAllByRole('row')[1];
    await expect(
      within(firstRow).getByText(first === 'descending' ? '$750.00' : '$90.00')
    ).toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { payoutsState: { status: 'loading' } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.queryByText(/No payouts here yet/)).not.toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { payoutsState: { status: 'success', data: [] } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/No payouts here yet/)).toBeInTheDocument();
  },
};

export const CouldNotLoad: Story = {
  args: { payoutsState: { status: 'error', error: 'offline' } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('Failed to load payouts: offline');
  },
};

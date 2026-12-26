import { expect } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/react';
import { SalesSummaryCards } from './SalesSummaryCards';
import { mockSales } from '@maple/react/storybook-fixtures';

const meta = {
  component: SalesSummaryCards,
  title: 'Sales/SalesSummaryCards',
  parameters: { layout: 'padded' },
} satisfies Meta<typeof SalesSummaryCards>;

export default meta;
type Story = StoryObj<typeof SalesSummaryCards>;

export const WithSales: Story = {
  args: { salesState: { status: 'success', data: mockSales } },
};

export const NoSales: Story = {
  args: { salesState: { status: 'success', data: [] } },
};

/** Not known yet is not $0.00. */
export const Loading: Story = {
  args: { salesState: { status: 'loading' } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Owed to artists')).toBeInTheDocument();
    await expect(canvas.queryByText(/\$0\.00/)).not.toBeInTheDocument();
  },
};

export const CouldNotLoad: Story = {
  args: { salesState: { status: 'error', error: 'offline' } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText('Owed to artists')).not.toBeInTheDocument();
  },
};

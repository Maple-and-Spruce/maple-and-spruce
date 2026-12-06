import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, userEvent, within, waitFor } from 'storybook/test';
import { ProductDataTable } from './ProductDataTable';
import {
  mockProduct,
  mockProducts,
  mockActiveProducts,
  mockArtists,
  mockCategories,
  mockProductDraftReadyToSell,
  mockProductDraftIncomplete,
} from '@maple/react/storybook-fixtures';
import type { Artist } from '@maple/ts/domain';
import type { Category } from '@maple/ts/domain';

// Create maps from arrays
const artistMap = new Map<string, Artist>(mockArtists.map((a) => [a.id, a]));
const categoryMap = new Map<string, Category>(mockCategories.map((c) => [c.id, c]));

const meta = {
  component: ProductDataTable,
  title: 'Inventory/ProductDataTable',
  parameters: {
    layout: 'fullscreen',
  },
  args: {
    onEdit: fn(),
    onDelete: fn(),
    artistMap,
    categoryMap,
  },
} satisfies Meta<typeof ProductDataTable>;

export default meta;
type Story = StoryObj<typeof ProductDataTable>;

/**
 * Loading state - shows skeleton table
 */
export const Loading: Story = {
  args: {
    productsState: { status: 'loading' },
  },
};

/**
 * Empty state - no products yet
 */
export const Empty: Story = {
  args: {
    productsState: { status: 'success', data: [] },
  },
};

/**
 * With products - shows product data grid
 */
export const WithProducts: Story = {
  args: {
    productsState: { status: 'success', data: mockProducts },
  },
};

/**
 * Filtered products - showing subset via filteredProducts prop
 */
export const FilteredProducts: Story = {
  args: {
    productsState: { status: 'success', data: mockProducts },
    filteredProducts: mockActiveProducts,
  },
};

/**
 * Error state - shows error message
 */
export const ErrorState: Story = {
  args: {
    productsState: { status: 'error', error: 'Failed to load products' },
  },
};

/**
 * Drafts not in Square yet (#380): a complete one can be made sellable, an
 * incomplete one says what it still needs. The estimated count reads "~20".
 */
export const DraftsAwaitingSale: Story = {
  args: {
    productsState: {
      status: 'success',
      data: [mockProduct, mockProductDraftReadyToSell, mockProductDraftIncomplete],
    },
    onMakeSellable: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Crochet Pumpkin, Small');

    // Only the two drafts outside Square get the action; the active product does not.
    const buttons = canvas.getAllByRole('button', { name: 'Make sellable' });
    await expect(buttons).toHaveLength(2);

    const readyRow = canvas.getByText('Crochet Pumpkin, Small').closest('[role="row"]') as HTMLElement;
    const incompleteRow = canvas.getByText('Striped Shawl').closest('[role="row"]') as HTMLElement;

    const readyButton = within(readyRow).getByRole('button', { name: 'Make sellable' });
    const incompleteButton = within(incompleteRow).getByRole('button', { name: 'Make sellable' });
    await expect(readyButton).toBeEnabled();
    await expect(incompleteButton).toBeDisabled();

    // The estimated count is marked as one.
    await expect(within(readyRow).getByText('~20')).toBeInTheDocument();

    await userEvent.click(readyButton);
    await waitFor(() =>
      expect(args.onMakeSellable).toHaveBeenCalledWith(mockProductDraftReadyToSell)
    );
  },
};

/** A Make sellable call in flight disables its button. */
export const MakingSellable: Story = {
  args: {
    productsState: { status: 'success', data: [mockProductDraftReadyToSell] },
    onMakeSellable: fn(),
    sellingIds: new Set([mockProductDraftReadyToSell.id]),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = await canvas.findByRole('button', { name: 'Make sellable' });
    await expect(button).toBeDisabled();
  },
};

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
import type { Artist, Product } from '@maple/ts/domain';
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

    const readyRow = canvas.getByText('Crochet Pumpkin, Small').closest('tr') as HTMLElement;
    const incompleteRow = canvas.getByText('Striped Shawl').closest('tr') as HTMLElement;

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

/**
 * Split (#382) is offered only on a draft outside Square with more than one
 * piece: not on an active product, nor on a one-off draft.
 */
export const SplitOnlyOnMultiPieceDrafts: Story = {
  args: {
    productsState: {
      status: 'success',
      data: [mockProduct, mockProductDraftReadyToSell, mockProductDraftIncomplete],
    },
    onSplit: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Crochet Pumpkin, Small');
    const splits = canvas.getAllByRole('button', { name: 'Split' });
    await expect(splits).toHaveLength(1);
    const readyRow = canvas.getByText('Crochet Pumpkin, Small').closest('tr') as HTMLElement;
    await userEvent.click(within(readyRow).getByRole('button', { name: 'Split' }));
    await waitFor(() => expect(args.onSplit).toHaveBeenCalledWith(mockProductDraftReadyToSell));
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

/**
 * The Code column (#381) shows register codes, every variant's, and a dash
 * for a product still on an opaque `prd_…` SKU.
 */
export const RegisterCodeColumn: Story = {
  args: {
    productsState: {
      status: 'success',
      data: [
        mockProduct,
        {
          ...mockProduct,
          id: 'prod-coded',
          variants: [
            { id: 'v-s', label: 'Small', sku: 'M7K', priceCents: 500, quantity: 3 },
            { id: 'v-m', label: 'Medium', sku: 'M9Q', priceCents: 700, quantity: 2 },
          ],
          squareCache: { ...mockProduct.squareCache, name: 'Crochet pumpkin' },
        },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Crochet pumpkin');
    await expect(canvas.getByText('M7K, M9Q')).toBeInTheDocument();
    await expect(canvas.queryByText('prd_abc12345')).not.toBeInTheDocument();
    await expect(canvas.getByRole('columnheader', { name: 'Code' })).toBeInTheDocument();
  },
};

/** A lesson rung up at the register, imported from Square as a draft with no artist. */
const lessonService: Product = {
  ...mockProductDraftIncomplete,
  id: 'prod-lesson',
  artistId: '',
  squareItemId: 'SQ-LESSON',
  kind: 'service',
  squareCache: { ...mockProductDraftIncomplete.squareCache, name: 'Fiddle lesson (1 hour)' },
};

/**
 * Service or stock: a row can be marked a service rung up at the register (a
 * lesson), and a service can go back to stock. A service shows as one, and
 * is never offered Make sellable.
 */
export const ServiceItems: Story = {
  args: {
    productsState: {
      status: 'success',
      data: [mockProductDraftReadyToSell, lessonService],
    },
    onMakeSellable: fn(),
    onToggleService: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Fiddle lesson (1 hour)');

    const stockRow = canvas.getByText('Crochet Pumpkin, Small').closest('tr') as HTMLElement;
    const lessonRow = canvas.getByText('Fiddle lesson (1 hour)').closest('tr') as HTMLElement;

    await expect(within(lessonRow).getByText('service')).toBeInTheDocument();
    await expect(within(lessonRow).queryByRole('button', { name: 'Make sellable' })).not.toBeInTheDocument();
    await expect(within(stockRow).getByRole('button', { name: 'Make sellable' })).toBeInTheDocument();

    await userEvent.click(within(stockRow).getByRole('button', { name: 'Not shop stock: a service' }));
    await waitFor(() =>
      expect(args.onToggleService).toHaveBeenCalledWith(mockProductDraftReadyToSell)
    );

    await userEvent.click(within(lessonRow).getByRole('button', { name: 'Back to shop stock' }));
    await waitFor(() => expect(args.onToggleService).toHaveBeenCalledWith(lessonService));
  },
};

/** A service/stock change in flight disables its button. */
export const ChangingKind: Story = {
  args: {
    productsState: { status: 'success', data: [lessonService] },
    onToggleService: fn(),
    kindChangingIds: new Set([lessonService.id]),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const button = await canvas.findByRole('button', { name: 'Back to shop stock' });
    await expect(button).toBeDisabled();
  },
};

/** A stage tab with nothing in it says so, and is not "No products yet". */
export const NothingInThisStage: Story = {
  args: {
    productsState: { status: 'success', data: mockProducts },
    filteredProducts: [],
    emptyMessage: 'Nothing needs a photo',
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Nothing needs a photo')).toBeInTheDocument();
    await expect(canvas.queryByText('No products yet')).not.toBeInTheDocument();
  },
};

/** Low stock is one click away, counted as numbers across every variant. */
export const SortByQuantity: Story = {
  args: { productsState: { status: 'success', data: mockProducts } },
  play: async ({ canvas }) => {
    const header = canvas.getByRole('columnheader', { name: 'Qty' });
    const sort = within(header).getByRole('button');
    await userEvent.click(sort);
    if (header.getAttribute('aria-sort') !== 'ascending') await userEvent.click(sort);
    const column = canvas.getAllByRole('columnheader').indexOf(header);
    const counts = canvas
      .getAllByRole('row')
      .slice(1)
      .map((row) => Number(within(row).getAllByRole('cell')[column].textContent?.replace('~', '')));
    await expect(counts).toEqual([...counts].sort((a, b) => a - b));
  },
};

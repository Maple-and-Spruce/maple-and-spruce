import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { ProductFilterToolbar, defaultFilters } from './ProductFilterToolbar';
import { mockArtists, mockCategories } from '@maple/react/storybook-fixtures';

const meta = {
  component: ProductFilterToolbar,
  title: 'Inventory/ProductFilterToolbar',
  parameters: {
    layout: 'padded',
  },
  args: {
    onFiltersChange: fn(),
    artists: mockArtists,
    categories: mockCategories,
  },
} satisfies Meta<typeof ProductFilterToolbar>;

export default meta;
type Story = StoryObj<typeof ProductFilterToolbar>;

/**
 * Default state - no filters applied
 */
export const Default: Story = {
  args: {
    filters: defaultFilters,
    totalCount: 25,
    filteredCount: 25,
  },
};

/**
 * With search filter applied
 */
export const WithSearchFilter: Story = {
  args: {
    filters: {
      ...defaultFilters,
      search: 'ceramic',
    },
    totalCount: 25,
    filteredCount: 5,
  },
};

/**
 * With category filter applied
 */
export const WithCategoryFilter: Story = {
  args: {
    filters: {
      ...defaultFilters,
      categoryIds: ['cat-001'],
    },
    totalCount: 25,
    filteredCount: 8,
  },
};

/**
 * With multiple filters applied
 */
export const WithMultipleFilters: Story = {
  args: {
    filters: {
      search: 'vase',
      categoryIds: ['cat-001'],
      artistIds: ['artist-001'],
      statuses: ['active'],
      inStockOnly: true,
      showServices: false,
    },
    totalCount: 25,
    filteredCount: 2,
  },
};

/**
 * Empty results after filtering
 */
export const NoResults: Story = {
  args: {
    filters: {
      ...defaultFilters,
      search: 'nonexistent product',
    },
    totalCount: 25,
    filteredCount: 0,
  },
};

/**
 * Services rung up at the register (lessons) are hidden; the switch says how
 * many and brings them back.
 */
export const ServicesHidden: Story = {
  args: {
    filters: defaultFilters,
    totalCount: 25,
    filteredCount: 20,
    serviceCount: 5,
    onFiltersChange: fn(),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const toggle = canvas.getByRole('switch', { name: 'Show services (5)' });
    await expect(toggle).not.toBeChecked();
    await userEvent.click(toggle);
    await expect(args.onFiltersChange).toHaveBeenCalledWith({
      ...defaultFilters,
      showServices: true,
    });
  },
};

/** With no services there is nothing to reveal, so there is no switch. */
export const NoServices: Story = {
  args: {
    filters: defaultFilters,
    totalCount: 25,
    filteredCount: 25,
    serviceCount: 0,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByText(/Show services/)).not.toBeInTheDocument();
  },
};

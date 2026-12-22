import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { EtsyImportTable } from './EtsyImportTable';
import {
  mockEtsyListings,
  mockEtsyListingAvailable,
  mockEtsyListingImported,
  mockEtsyListingMultiVariant,
} from '@maple/react/storybook-fixtures';

const meta = {
  component: EtsyImportTable,
  title: 'EtsyImport/EtsyImportTable',
  parameters: { layout: 'fullscreen' },
  args: {
    selection: [],
    onSelectionChange: fn(),
    hideImported: true,
  },
} satisfies Meta<typeof EtsyImportTable>;

export default meta;
type Story = StoryObj<typeof EtsyImportTable>;

export const Empty: Story = {
  args: { listingsState: { status: 'success', data: [] } },
};

export const Loading: Story = {
  args: { listingsState: { status: 'loading' } },
};

export const OnlyAvailable: Story = {
  args: { listingsState: { status: 'success', data: [mockEtsyListingAvailable] } },
};

export const MixOfStates: Story = {
  args: { listingsState: { status: 'success', data: mockEtsyListings }, hideImported: false },
};

export const HideImportedEnabled: Story = {
  args: { listingsState: { status: 'success', data: mockEtsyListings }, hideImported: true },
};

export const MultiVariantDisabled: Story = {
  args: {
    listingsState: { status: 'success', data: [mockEtsyListingAvailable, mockEtsyListingMultiVariant] },
    hideImported: false,
  },
};

export const AllImported: Story = {
  args: {
    listingsState: { status: 'success', data: [mockEtsyListingImported] },
    hideImported: false,
  },
};

const secondListing = {
  ...mockEtsyListingAvailable,
  listing: {
    ...mockEtsyListingAvailable.listing,
    listing_id: 990002,
    title: 'Aardvark ornament',
    price: { ...mockEtsyListingAvailable.listing.price, amount: 10000, divisor: 100 },
  },
};

/** Only what can be imported can be ticked, one by one or all at once. */
export const TickListings: Story = {
  args: {
    listingsState: {
      status: 'success',
      data: [mockEtsyListingAvailable, secondListing, mockEtsyListingImported],
    },
    hideImported: false,
  },
  render: function Selectable(args) {
    const [selection, setSelection] = useState(args.selection);
    return (
      <EtsyImportTable
        {...args}
        selection={selection}
        onSelectionChange={(next) => {
          setSelection(next);
          args.onSelectionChange(next);
        }}
      />
    );
  },
  play: async ({ canvas, args }) => {
    const box = (name: string) => canvas.getByRole('checkbox', { name });
    const first = mockEtsyListingAvailable.listing;
    const all = 'Select all listings';
    await expect(box(`Select ${mockEtsyListingImported.listing.title}`)).toBeDisabled();

    await userEvent.click(box(`Select ${first.title}`));
    await expect(args.onSelectionChange).toHaveBeenLastCalledWith([first.listing_id]);
    await expect(box(all)).not.toBeChecked();

    await userEvent.click(box(all));
    await expect(args.onSelectionChange).toHaveBeenLastCalledWith([first.listing_id, 990002]);
    await expect(box(all)).toBeChecked();

    await userEvent.click(box(`Select ${first.title}`));
    await expect(args.onSelectionChange).toHaveBeenLastCalledWith([990002]);
    await userEvent.click(box(all));
    await userEvent.click(box(all));
    await expect(args.onSelectionChange).toHaveBeenLastCalledWith([]);
  },
};

/** $100 is more than $9. Sorted as text, which it used to be, it came first. */
export const SortByPrice: Story = {
  args: {
    listingsState: {
      status: 'success',
      data: [
        secondListing,
        {
          ...secondListing,
          listing: {
            ...secondListing.listing,
            listing_id: 990003,
            title: 'Badger ornament',
            price: { ...secondListing.listing.price, amount: 900, divisor: 100 },
          },
        },
      ],
    },
  },
  play: async ({ canvas }) => {
    const header = canvas.getByRole('columnheader', { name: 'Price' });
    const sort = within(header).getByRole('button');
    await userEvent.click(sort);
    if (header.getAttribute('aria-sort') !== 'ascending') await userEvent.click(sort);
    const [, cheapest, dearest] = canvas.getAllByRole('row');
    await expect(within(cheapest).getByText('Badger ornament')).toBeInTheDocument();
    await expect(within(dearest).getByText('Aardvark ornament')).toBeInTheDocument();
  },
};

/** Nothing left to import reads differently from nothing on Etsy. */
export const EverythingImported: Story = {
  args: { listingsState: { status: 'success', data: [mockEtsyListingImported] } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText('Every listing is already imported.')).toBeInTheDocument();
    await expect(canvas.getByRole('checkbox', { name: 'Select all listings' })).toBeDisabled();
  },
};

export const CouldNotLoad: Story = {
  args: { listingsState: { status: 'error', error: 'offline' } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole('alert')).toHaveTextContent('Failed to fetch Etsy listings: offline');
  },
};

import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, within, userEvent, waitFor } from 'storybook/test';
import {
  mockArtists,
  mockCategories,
  mockProductDraftReadyToSell,
} from '@maple/react/storybook-fixtures';
import type { ImportProductInput, Product } from '@maple/ts/domain';
import type { ImportProductsResponse } from '@maple/ts/firebase/api-types';
import { InventoryImport } from './InventoryImport';

/**
 * Inventory import (#382): the CSV is previewed before anything is written,
 * and every row is imported as a draft. All people here are invented.
 */
const meta = {
  component: InventoryImport,
  title: 'Inventory/InventoryImport',
  parameters: { a11y: { disable: true } },
} satisfies Meta<typeof InventoryImport>;

export default meta;
type Story = StoryObj<typeof InventoryImport>;

const alreadyImported: Product = {
  ...mockProductDraftReadyToSell,
  id: 'prod-imported',
  importKey: 'shelf-a/4',
};

const success = <T,>(data: T) => ({ status: 'success' as const, data });

const CSV = [
  'folder,item_id,name,category,stone_material,price,count,count_range,count_confidence,maker,notes',
  `shelf-a,1,Crochet pumpkin,Textiles,,$5,3,,high,${mockArtists[0].name},`,
  'shelf-a,2,Bar necklace,Jewelry,brass,18,12,10-14,med,Rowan Ashfield,"counted from photo"',
  'shelf-a,3,Felt fox,Plush,,,1,,high,Rowan Ashfield?,',
  'shelf-a,4,Old row,Textiles,,10,2,,high,,',
].join('\n');

const csvFile = () => new File([CSV], 'walkthrough.csv', { type: 'text/csv' });

const baseArgs = {
  productsState: success([alreadyImported]),
  artistsState: success(mockArtists),
  categoriesState: success(mockCategories),
};

export const PreviewThenImport: Story = {
  args: {
    ...baseArgs,
    onImport: fn(
      async (products: ImportProductInput[]): Promise<ImportProductsResponse> => ({
        created: products.map((p, i) => ({
          ...mockProductDraftReadyToSell,
          id: `new-${i}`,
          importKey: p.importKey,
        })),
        skipped: [],
        invalid: [],
      })
    ),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(canvas.getByLabelText('CSV file'), csvFile());

    expect(
      await canvas.findByText(
        '1 row ready to sell, 2 rows will stay drafts, 1 row already imported.'
      )
    ).toBeInTheDocument();
    expect(canvas.getByText('Maker has no artist record, Count is an estimate')).toBeInTheDocument();
    expect(canvas.getByText('Already imported')).toBeInTheDocument();
    expect(canvas.getByText('Rowan Ashfield: 2 rows')).toBeInTheDocument();
    expect(canvas.getByText(/No category matches Plush/)).toBeInTheDocument();
    // Nothing is written until Import is pressed.
    expect(args.onImport).not.toHaveBeenCalled();

    await userEvent.click(canvas.getByRole('button', { name: 'Import 3 drafts' }));

    expect(await canvas.findByText(/Imported 3 drafts/)).toBeInTheDocument();
    const sent = (args.onImport as ReturnType<typeof fn>).mock.calls[0][0] as ImportProductInput[];
    expect(sent.map((p) => p.importKey)).toEqual(['shelf-a/1', 'shelf-a/2', 'shelf-a/3']);
    // The ready row carries its matched artist; the guess is left for a person.
    expect(sent[0]).toMatchObject({ artistId: mockArtists[0].id, countVerified: true });
    expect(sent[1]).toMatchObject({ artistId: '', countVerified: false, listingMode: 'grouped' });
    expect(sent[2].notes).toMatch(/^Maker guess: Rowan Ashfield/);
    expect(canvas.queryByRole('button', { name: /^Import/ })).not.toBeInTheDocument();
  },
};

export const FileMissingColumns: Story = {
  args: { ...baseArgs, onImport: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(
      canvas.getByLabelText('CSV file'),
      new File(['item_id,name\n1,Thing'], 'bad.csv', { type: 'text/csv' })
    );
    expect(
      await canvas.findByText('The file is missing the column(s): price, count, maker.')
    ).toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: /^Import/ })).not.toBeInTheDocument();
    expect(args.onImport).not.toHaveBeenCalled();
  },
};

export const ImportFails: Story = {
  args: {
    ...baseArgs,
    onImport: fn(async () => {
      throw new Error('The server is unavailable.');
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(canvas.getByLabelText('CSV file'), csvFile());
    await userEvent.click(await canvas.findByRole('button', { name: 'Import 3 drafts' }));
    expect(await canvas.findByText('The server is unavailable.')).toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { ...baseArgs, productsState: { status: 'loading' }, onImport: fn() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByLabelText('Loading inventory')).toHaveAttribute('aria-busy', 'true');
    expect(canvas.queryByText('Choose CSV')).not.toBeInTheDocument();
  },
};

export const LoadError: Story = {
  args: {
    ...baseArgs,
    artistsState: { status: 'error', error: 'offline' },
    onImport: fn(),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() =>
      expect(canvas.getByText(/Could not load the products, artists and categories/)).toBeInTheDocument()
    );
    expect(canvas.queryByText('Choose CSV')).not.toBeInTheDocument();
  },
};

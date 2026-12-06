import type { Meta, StoryObj } from '@storybook/react';
import { expect, within, userEvent } from 'storybook/test';
import type { Product } from '@maple/ts/domain';
import { mockArtists, mockProduct } from '@maple/react/storybook-fixtures';
import { RegisterCodeChecklist } from './RegisterCodeChecklist';

/**
 * Register code checklist (#381): one row per code to write on dot stickers,
 * with how many dots; only active shop stock with a code is listed.
 */

const pumpkin: Product = {
  ...mockProduct,
  id: 'prod-pumpkin',
  artistId: mockArtists[1].id,
  variants: [
    { id: 'v-s', label: 'Small', sku: 'M7K', priceCents: 500, quantity: 3 },
    { id: 'v-m', label: 'Medium', sku: 'm9q', priceCents: 700, quantity: 2 },
  ],
  squareCache: { ...mockProduct.squareCache, name: 'Crochet pumpkin' },
};

const necklace: Product = {
  ...mockProduct,
  id: 'prod-necklace',
  artistId: mockArtists[0].id,
  variants: [{ id: 'v-n', label: 'Regular', sku: 'L4T', priceCents: 2800, quantity: 1 }],
  squareCache: { ...mockProduct.squareCache, name: 'Micro macrame necklace, labradorite' },
};

const uncoded: Product = { ...mockProduct, id: 'prod-uncoded' };
const draft: Product = { ...necklace, id: 'prod-draft', status: 'draft' };
/** A lesson rung up at the register: in Square with a code, but not stock. */
const lesson: Product = {
  ...necklace,
  id: 'prod-lesson',
  kind: 'service',
  variants: [{ id: 'v-lesson', label: 'Regular', sku: 'L9W', priceCents: 4000, quantity: 1 }],
  squareCache: { ...mockProduct.squareCache, name: 'Guitar lesson (1 hour)' },
};

const artists = [
  { ...mockArtists[0], codeLetter: 'L' },
  { ...mockArtists[1], codeLetter: 'M' },
];

const meta = {
  component: RegisterCodeChecklist,
  title: 'Inventory/RegisterCodeChecklist',
  parameters: { layout: 'padded' },
  args: {
    artists,
    productsState: { status: 'success', data: [pumpkin, necklace, uncoded, draft, lesson] },
  },
} satisfies Meta<typeof RegisterCodeChecklist>;

export default meta;
type Story = StoryObj<typeof RegisterCodeChecklist>;

/** The body rows' text, cell by cell. */
function bodyRows(canvasElement: HTMLElement): string[][] {
  const table = within(canvasElement).getByRole('table', { name: 'Register code checklist' });
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell').map((c) => c.textContent ?? ''));
}

export const EveryCode: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // The uncoded, draft and service items are left off.
    const rows = bodyRows(canvasElement);
    expect(rows.map((r) => r[1])).toEqual(['L4T', 'M7K', 'M9Q']);
    expect(canvas.queryByText('L9W')).not.toBeInTheDocument();
    // Code, item, artist, price, dots to write.
    expect(rows[1].slice(1)).toEqual([
      'M7K',
      'Crochet pumpkin, Small',
      artists[1].name,
      '$5.00',
      '3',
    ]);
    expect(canvas.getByText('3 codes, 6 dots to write')).toBeInTheDocument();
    expect(canvas.getByRole('button', { name: 'Print' })).toBeEnabled();
  },
};

export const OneArtist: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByLabelText('Artist'));
    await userEvent.click(
      await within(document.body).findByRole('option', { name: `${artists[1].name} (M)` }),
    );
    expect(bodyRows(canvasElement).map((r) => r[1])).toEqual(['M7K', 'M9Q']);
    expect(canvas.getByText('2 codes, 5 dots to write')).toBeInTheDocument();
  },
};

export const NoCodesYet: Story = {
  args: { productsState: { status: 'success', data: [uncoded] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText(/No register codes yet/)).toBeInTheDocument();
    expect(canvas.getByRole('button', { name: 'Print' })).toBeDisabled();
  },
};

export const Loading: Story = {
  args: { productsState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByLabelText('Loading register codes')).toHaveAttribute('aria-busy', 'true');
    expect(canvas.queryByText(/No register codes yet/)).not.toBeInTheDocument();
  },
};

export const LoadFailed: Story = {
  args: { productsState: { status: 'error', error: 'offline' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(
      canvas.getByText('Could not load the products for the code checklist.'),
    ).toBeInTheDocument();
    expect(canvas.queryByText(/No register codes yet/)).not.toBeInTheDocument();
  },
};

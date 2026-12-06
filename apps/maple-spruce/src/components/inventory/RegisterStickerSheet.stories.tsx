import type { Meta, StoryObj } from '@storybook/react';
import { expect, within, userEvent } from 'storybook/test';
import type { Product } from '@maple/ts/domain';
import { mockArtists, mockProduct } from '@maple/react/storybook-fixtures';
import { RegisterStickerSheet } from './RegisterStickerSheet';

/**
 * Register code stickers (#381): one per item in stock by default, or one per
 * code; only active products with a code print.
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
  component: RegisterStickerSheet,
  title: 'Inventory/RegisterStickerSheet',
  parameters: { layout: 'padded' },
  args: {
    artists,
    productsState: { status: 'success', data: [pumpkin, necklace, uncoded, draft, lesson] },
  },
} satisfies Meta<typeof RegisterStickerSheet>;

export default meta;
type Story = StoryObj<typeof RegisterStickerSheet>;

export const OnePerItemInStock: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // 3 small + 2 medium pumpkins + 1 necklace; the uncoded, draft and service
    // items print nothing.
    expect(canvas.getAllByTestId('register-sticker')).toHaveLength(6);
    expect(canvas.queryByText('L9W')).not.toBeInTheDocument();
    // Small labels by default: code and price, no name.
    expect(canvas.getByText('6 stickers, 1 sheet of 80')).toBeInTheDocument();
    expect(canvas.getAllByText('M9Q')).toHaveLength(2);
    expect(canvas.queryByText('Crochet pumpkin, Small')).not.toBeInTheDocument();
    expect(canvas.getByText('$28.00')).toBeInTheDocument();
  },
};

/** The larger address labels carry the name as well. */
export const AddressLabels: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByLabelText('Sticker size'));
    await userEvent.click(
      await within(document.body).findByRole('option', { name: /Avery 5160/ }),
    );
    expect(canvas.getByText('6 stickers, 1 sheet of 30')).toBeInTheDocument();
    expect(canvas.getAllByText('Crochet pumpkin, Small')).toHaveLength(3);
  },
};

export const OnePerCodeForOneArtist: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'One per code' }));
    expect(canvas.getAllByTestId('register-sticker')).toHaveLength(3);

    await userEvent.click(canvas.getByLabelText('Artist'));
    await userEvent.click(
      await within(document.body).findByRole('option', { name: `${artists[1].name} (M)` }),
    );
    const codes = canvas.getAllByTestId('register-sticker').map((el) => el.textContent);
    expect(codes).toHaveLength(2);
    expect(codes.every((t) => t?.startsWith('M'))).toBe(true);
  },
};

export const NoCodesYet: Story = {
  args: { productsState: { status: 'success', data: [uncoded] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText(/No stickers to print/)).toBeInTheDocument();
    expect(canvas.getByRole('button', { name: 'Print' })).toBeDisabled();
  },
};

export const Loading: Story = {
  args: { productsState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByLabelText('Loading stickers')).toHaveAttribute('aria-busy', 'true');
    expect(canvas.queryByText(/No stickers to print/)).not.toBeInTheDocument();
  },
};

export const LoadFailed: Story = {
  args: { productsState: { status: 'error', error: 'offline' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    expect(canvas.getByText('Could not load the products for stickers.')).toBeInTheDocument();
    expect(canvas.queryByText(/No stickers to print/)).not.toBeInTheDocument();
  },
};

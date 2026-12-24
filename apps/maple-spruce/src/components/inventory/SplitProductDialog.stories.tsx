import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, within, userEvent, waitFor } from 'storybook/test';
import { mockProductDraftReadyToSell } from '@maple/react/storybook-fixtures';
import type { Product, SplitPart } from '@maple/ts/domain';
import type { SplitProductResponse } from '@maple/ts/firebase/api-types';
import { SplitProductDialog } from './SplitProductDialog';

/**
 * Split (#382): parts take quantity off a draft; what they take, the
 * original loses.
 */
const rings: Product = {
  ...mockProductDraftReadyToSell,
  id: 'prod-rings',
  variants: [{ ...mockProductDraftReadyToSell.variants[0], priceCents: 4500, quantity: 9 }],
  squareCache: { ...mockProductDraftReadyToSell.squareCache, name: 'Stone rings' },
};

const meta = {
  component: SplitProductDialog,
  title: 'Inventory/SplitProductDialog',
  parameters: { layout: 'centered', a11y: { disable: true } },
  args: { product: rings, onClose: fn() },
} satisfies Meta<typeof SplitProductDialog>;

export default meta;
type Story = StoryObj<typeof SplitProductDialog>;

const body = () => within(document.body);

const ok = async (): Promise<SplitProductResponse> => ({ created: [], remaining: null });

export const SplitTwoParts: Story = {
  args: { onSplit: fn(ok) },
  play: async ({ args }) => {
    const canvas = body();
    expect(await canvas.findByText(/9 in stock at \$45\.00/)).toBeInTheDocument();

    await userEvent.type(canvas.getByLabelText('Part 1 name'), 'Labradorite ring');
    const qty1 = canvas.getAllByLabelText('Quantity')[0];
    await userEvent.clear(qty1);
    await userEvent.type(qty1, '4');
    await userEvent.type(canvas.getAllByLabelText('Material')[0], 'labradorite');

    await userEvent.click(canvas.getByRole('button', { name: 'Add part' }));
    await userEvent.type(canvas.getByLabelText('Part 2 name'), 'Moonstone ring');
    await userEvent.type(canvas.getAllByLabelText('Price')[1], '50');

    expect(canvas.getByText('4 will stay on Stone rings.')).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Split' }));

    await waitFor(() => expect(args.onClose).toHaveBeenCalled());
    const [id, parts] = (args.onSplit as ReturnType<typeof fn>).mock.calls[0] as [
      string,
      SplitPart[],
    ];
    expect(id).toBe('prod-rings');
    expect(parts).toEqual([
      { name: 'Labradorite ring', quantity: 4, priceCents: undefined, materials: ['labradorite'] },
      { name: 'Moonstone ring', quantity: 1, priceCents: 5000, materials: undefined },
    ]);
  },
};

export const TooMany: Story = {
  args: { onSplit: fn(ok) },
  play: async ({ args }) => {
    const canvas = body();
    await userEvent.type(await canvas.findByLabelText('Part 1 name'), 'Everything and more');
    const qty = canvas.getByLabelText('Quantity');
    await userEvent.clear(qty);
    await userEvent.type(qty, '12');
    expect(
      canvas.getByText('The parts add up to 12, but there are only 9.')
    ).toBeInTheDocument();
    expect(canvas.getByRole('button', { name: 'Split' })).toBeDisabled();
    expect(args.onSplit).not.toHaveBeenCalled();
  },
};

export const TakesAll: Story = {
  args: { onSplit: fn(ok) },
  play: async () => {
    const canvas = body();
    await userEvent.type(await canvas.findByLabelText('Part 1 name'), 'All rings');
    const qty = canvas.getByLabelText('Quantity');
    await userEvent.clear(qty);
    await userEvent.type(qty, '9');
    expect(
      canvas.getByText('The parts take all 9, so Stone rings will be removed.')
    ).toBeInTheDocument();
  },
};

export const SplitFails: Story = {
  args: {
    onSplit: fn(async () => {
      throw new Error('Only a draft that is not in Square yet can be split.');
    }),
  },
  play: async ({ args }) => {
    const canvas = body();
    await userEvent.type(await canvas.findByLabelText('Part 1 name'), 'One ring');
    await userEvent.click(canvas.getByRole('button', { name: 'Split' }));
    expect(
      await canvas.findByText('Only a draft that is not in Square yet can be split.')
    ).toBeInTheDocument();
    expect(args.onClose).not.toHaveBeenCalled();
  },
};

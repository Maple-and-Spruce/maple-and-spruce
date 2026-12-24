import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, within, userEvent } from 'storybook/test';
import type { MakeProductsSellableResponse } from '@maple/ts/firebase/api-types';
import { BulkSellDialog } from './BulkSellDialog';

/**
 * Make ready drafts sellable (#382): a dry run lists what will go to Square,
 * and nothing is created until the button is pressed.
 */
const meta = {
  component: BulkSellDialog,
  title: 'Inventory/BulkSellDialog',
  parameters: { layout: 'centered', a11y: { disable: true } },
  args: { open: true, onClose: fn() },
} satisfies Meta<typeof BulkSellDialog>;

export default meta;
type Story = StoryObj<typeof BulkSellDialog>;

const body = () => within(document.body);

const preview: MakeProductsSellableResponse = {
  dryRun: true,
  sold: [
    { productId: 'p1', name: 'Crochet pumpkin' },
    { productId: 'p2', name: 'Bar necklace' },
    { productId: 'p3', name: 'Felt fox' },
  ],
  failed: [],
};

export const PreviewThenSell: Story = {
  args: {
    onSell: fn(async (dryRun: boolean) =>
      dryRun
        ? preview
        : {
            dryRun: false,
            sold: preview.sold.slice(0, 2),
            failed: [{ productId: 'p3', name: 'Felt fox', message: 'Code L7K is already in use.' }],
          }
    ),
  },
  play: async ({ args }) => {
    const canvas = body();
    expect(await canvas.findByText(/This will create 3 items in Square/)).toBeInTheDocument();
    expect(canvas.getByText('Bar necklace')).toBeInTheDocument();
    expect(args.onSell).toHaveBeenCalledTimes(1);
    expect(args.onSell).toHaveBeenCalledWith(true);

    await userEvent.click(canvas.getByRole('button', { name: 'Make 3 drafts sellable' }));

    expect(await canvas.findByText('2 drafts are now in Square.')).toBeInTheDocument();
    expect(canvas.getByText('Code L7K is already in use.')).toBeInTheDocument();
    expect(args.onSell).toHaveBeenLastCalledWith(false);
    expect(canvas.queryByRole('button', { name: /sellable$/ })).not.toBeInTheDocument();
  },
};

export const NothingReady: Story = {
  args: { onSell: fn(async () => ({ dryRun: true, sold: [], failed: [] })) },
  play: async ({ args }) => {
    const canvas = body();
    expect(await canvas.findByText(/No drafts are ready/)).toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: /sellable$/ })).not.toBeInTheDocument();
    expect(args.onSell).toHaveBeenCalledTimes(1);
  },
};

export const LongListIsCut: Story = {
  args: {
    onSell: fn(async () => ({
      dryRun: true,
      sold: Array.from({ length: 12 }, (_, i) => ({ productId: `p${i}`, name: `Item ${i + 1}` })),
      failed: [],
    })),
  },
  play: async () => {
    const canvas = body();
    expect(await canvas.findByText('and 4 more')).toBeInTheDocument();
    expect(canvas.queryByText('Item 9')).not.toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { onSell: fn(() => new Promise<MakeProductsSellableResponse>(() => undefined)) },
  play: async () => {
    const canvas = body();
    expect(await canvas.findByLabelText('Counting drafts ready to sell')).toHaveAttribute(
      'aria-busy',
      'true'
    );
    expect(canvas.queryByText(/No drafts are ready/)).not.toBeInTheDocument();
  },
};

export const PreviewFails: Story = {
  args: {
    onSell: fn(async () => {
      throw new Error('Square is unavailable.');
    }),
  },
  play: async () => {
    const canvas = body();
    expect(await canvas.findByText('Square is unavailable.')).toBeInTheDocument();
    expect(canvas.queryByText(/No drafts are ready/)).not.toBeInTheDocument();
  },
};

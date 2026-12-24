import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, within, userEvent, waitFor } from 'storybook/test';
import type { AssignRegisterCodesResponse } from '@maple/ts/firebase/api-types';
import { AssignCodesDialog } from './AssignCodesDialog';

/**
 * Assign register codes (#381): a dry run says what will happen, and nothing
 * is written until Assign codes is pressed.
 */
const meta = {
  component: AssignCodesDialog,
  title: 'Inventory/AssignCodesDialog',
  parameters: { layout: 'centered', a11y: { disable: true } },
  args: { open: true, onClose: fn() },
} satisfies Meta<typeof AssignCodesDialog>;

export default meta;
type Story = StoryObj<typeof AssignCodesDialog>;

const body = () => within(document.body);

const preview: AssignRegisterCodesResponse = {
  dryRun: true,
  assigned: [
    { productId: 'p1', name: 'Crochet pumpkin', codes: [], variantCount: 2 },
    { productId: 'p2', name: 'Bar necklace', codes: [], variantCount: 1 },
  ],
  needsLetter: [{ artistId: 'a3', artistName: 'Olive Thompson', productCount: 4 }],
  failed: [],
};

const done: AssignRegisterCodesResponse = {
  ...preview,
  dryRun: false,
  assigned: [
    { productId: 'p1', name: 'Crochet pumpkin', codes: ['M7K', 'M9Q'], variantCount: 2 },
    { productId: 'p2', name: 'Bar necklace', codes: ['L4T'], variantCount: 1 },
  ],
};

export const PreviewThenAssign: Story = {
  args: {
    onAssign: fn(async (dryRun: boolean) => (dryRun ? preview : done)),
  },
  play: async ({ args }) => {
    const canvas = body();
    expect(await canvas.findByText(/2 products in Square will get codes \(3 codes\)/)).toBeInTheDocument();
    expect(canvas.getByText('Olive Thompson: 4 products')).toBeInTheDocument();
    expect(args.onAssign).toHaveBeenCalledTimes(1);
    expect(args.onAssign).toHaveBeenCalledWith(true);

    await userEvent.click(canvas.getByRole('button', { name: 'Assign codes' }));

    expect(await canvas.findByText('2 products now have register codes.')).toBeInTheDocument();
    expect(args.onAssign).toHaveBeenLastCalledWith(false);
    expect(canvas.queryByRole('button', { name: 'Assign codes' })).not.toBeInTheDocument();
  },
};

export const NothingToAssign: Story = {
  args: {
    onAssign: fn(async () => ({ ...preview, assigned: [], needsLetter: [] })),
  },
  play: async () => {
    const canvas = body();
    expect(
      await canvas.findByText('Every product in Square already has a register code.'),
    ).toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: 'Assign codes' })).not.toBeInTheDocument();
  },
};

export const SquareRefusesOne: Story = {
  args: {
    onAssign: fn(async (dryRun: boolean) =>
      dryRun
        ? preview
        : {
            ...done,
            assigned: done.assigned.slice(1),
            failed: [{ productId: 'p1', name: 'Crochet pumpkin', message: 'Catalog variation not found' }],
          },
    ),
  },
  play: async () => {
    const canvas = body();
    await userEvent.click(await canvas.findByRole('button', { name: 'Assign codes' }));
    expect(await canvas.findByText('1 product now has register codes.')).toBeInTheDocument();
    expect(canvas.getByText('Catalog variation not found')).toBeInTheDocument();
  },
};

export const Counting: Story = {
  args: {
    onAssign: fn(() => new Promise<AssignRegisterCodesResponse>(() => undefined)),
  },
  play: async () => {
    const canvas = body();
    await waitFor(() =>
      expect(canvas.getByLabelText('Counting products without codes')).toHaveAttribute('aria-busy', 'true'),
    );
    expect(canvas.queryByText(/will get codes/)).not.toBeInTheDocument();
  },
};

export const CountFails: Story = {
  args: {
    onAssign: fn(async () => {
      throw new Error('Network down');
    }),
  },
  play: async () => {
    const canvas = body();
    expect(await canvas.findByText('Network down')).toBeInTheDocument();
    expect(canvas.queryByRole('button', { name: 'Assign codes' })).not.toBeInTheDocument();
  },
};

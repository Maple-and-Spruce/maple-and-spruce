import type { Meta, StoryObj } from '@storybook/react';
import { Box } from '@mui/material';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { Product } from '@maple/ts/domain';
import { mockProductDraft } from '@maple/react/storybook-fixtures';
import { WalkthroughPhotoImport } from './WalkthroughPhotoImport';

function draft(id: string, name: string, importKey: string, over: Partial<Product> = {}): Product {
  return {
    ...mockProductDraft,
    id,
    importKey,
    identificationPhoto: undefined,
    // Walkthrough drafts are not in Square yet, so they have no Square image.
    squareItemId: '',
    squareVariationId: undefined,
    squareCache: { ...mockProductDraft.squareCache, name, imageUrl: undefined },
    ...over,
  };
}

const products: Product[] = [
  draft('p-cowl', 'Teal cowl', 'al-alcove/COWL'),
  draft('p-pump-1', 'Crochet pumpkin, small', 'pk/PUMP'),
  draft('p-pump-2', 'Crochet pumpkin, large', 'pk/PUMP'),
  draft('p-mug', 'Leaf mug', 'sh/MUG', {
    identificationPhoto: {
      url: 'https://storage.example.com/mug.jpg',
      storagePath: 'products/p-mug/identification/a.jpg',
    },
  }),
];

const crop = (name: string) => new File(['x'], name, { type: 'image/jpeg' });
const crops = () => [
  crop('al-alcove__COWL.jpg'),
  crop('pk__PUMP.jpg'),
  crop('sh__MUG.jpg'),
  crop('w1__SOLD.jpg'),
];

const meta = {
  component: WalkthroughPhotoImport,
  title: 'Inventory/WalkthroughPhotoImport',
  decorators: [
    (Story) => (
      <Box sx={{ maxWidth: 900, p: 2 }}>
        <Story />
      </Box>
    ),
  ],
  args: {
    productsState: { status: 'success', data: products },
    uploadPhoto: fn(async () => undefined),
  },
} satisfies Meta<typeof WalkthroughPhotoImport>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MatchAndUpload: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(canvas.getByLabelText('Choose crop files'), crops());

    // The pumpkin crop serves both pumpkins split from one walkthrough row.
    await expect(
      canvas.getByText('4 products matched from 4 files, 1 already with a photo'),
    ).toBeInTheDocument();
    await expect(canvas.getByText(/No product for: w1__SOLD\.jpg/)).toBeInTheDocument();

    // The mug keeps the photo it has.
    await userEvent.click(canvas.getByRole('button', { name: 'Upload 3 photos' }));
    await waitFor(() => expect(canvas.getByText('3 photos added.')).toBeInTheDocument());
    const ids = (args.uploadPhoto as ReturnType<typeof fn>).mock.calls.map((c) => c[0]);
    await expect(ids).toEqual(['p-cowl', 'p-pump-1', 'p-pump-2']);
  },
};

export const ReplaceExisting: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(canvas.getByLabelText('Choose crop files'), crops());
    await userEvent.click(canvas.getByLabelText('Replace photos products already have'));

    await userEvent.click(canvas.getByRole('button', { name: 'Upload 4 photos' }));
    await waitFor(() => expect(canvas.getByText('4 photos added.')).toBeInTheDocument());
    await expect(args.uploadPhoto).toHaveBeenCalledWith('p-mug', expect.any(File));
  },
};

export const SomeFail: Story = {
  args: {
    uploadPhoto: fn(async (productId: string) => {
      if (productId === 'p-pump-2') throw new Error('Square is down');
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(canvas.getByLabelText('Choose crop files'), crops());
    await userEvent.click(canvas.getByRole('button', { name: 'Upload 3 photos' }));
    await waitFor(() =>
      expect(
        canvas.getByText(/2 photos added\. 1 failed: Crochet pumpkin, large \(Square is down\)/),
      ).toBeInTheDocument(),
    );
  },
};

export const Loading: Story = {
  args: { productsState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText('Loading products')).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.queryByText('Choose crop files')).not.toBeInTheDocument();
  },
};

export const LoadFailed: Story = {
  args: { productsState: { status: 'error', error: 'offline' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'Could not load the products to match photos to.',
    );
  },
};

import type { Meta, StoryObj } from '@storybook/react';
import { Box } from '@mui/material';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { ProductPhoto } from '@maple/ts/domain';
import { mockProduct } from '@maple/react/storybook-fixtures';
import type { prepareImageForUpload } from '@maple/react/ui';
import { ListingPhotos } from './ListingPhotos';

// A one-pixel image, so the stories fetch nothing.
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
const photo = (n: number): ProductPhoto => ({
  url: PIXEL,
  storagePath: `products/${mockProduct.id}/listing/${n}.jpg`,
});
const file = () => new File(['x'], 'cowl.jpg', { type: 'image/jpeg' });
const passThrough: typeof prepareImageForUpload = async (f: File) => ({ ok: true, file: f });

const meta = {
  component: ListingPhotos,
  title: 'Inventory/ListingPhotos',
  parameters: { layout: 'centered' },
  decorators: [
    (Story) => (
      <Box sx={{ width: 480, p: 2 }}>
        <Story />
      </Box>
    ),
  ],
  args: { prepareFile: passThrough },
} satisfies Meta<typeof ListingPhotos>;

export default meta;
type Story = StoryObj<typeof meta>;

export const NoneYet: Story = {
  args: {
    product: { ...mockProduct, listingPhotos: undefined },
    uploadPhoto: fn(async () => [photo(1)]),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No listing photos yet.')).toBeInTheDocument();

    await userEvent.upload(canvas.getByLabelText('Choose listing photos'), file());

    await waitFor(() => expect(canvas.getByAltText('Listing photo 1')).toBeInTheDocument());
    await expect(args.uploadPhoto).toHaveBeenCalledWith(mockProduct.id, expect.any(File));
    await expect(canvas.queryByText('No listing photos yet.')).not.toBeInTheDocument();
  },
};

export const RemovingOne: Story = {
  args: {
    product: { ...mockProduct, listingPhotos: [photo(1), photo(2)] },
    removePhoto: fn(async () => [photo(2)]),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('listitem')).toHaveLength(2);

    await userEvent.click(canvas.getByRole('button', { name: 'Remove listing photo 1' }));

    await waitFor(() => expect(canvas.getAllByRole('listitem')).toHaveLength(1));
    await expect(args.removePhoto).toHaveBeenCalledWith(mockProduct.id, photo(1).storagePath);
  },
};

export const Full: Story = {
  args: {
    product: {
      ...mockProduct,
      listingPhotos: Array.from({ length: 10 }, (_, i) => photo(i + 1)),
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Add listing photos' })).toBeDisabled();
    await expect(canvas.getByText('10 is the most Etsy takes.')).toBeInTheDocument();
  },
};

export const UploadFails: Story = {
  args: {
    product: { ...mockProduct, listingPhotos: undefined },
    uploadPhoto: fn(async () => {
      throw new Error('A product takes at most 10 listing photos, as Etsy does.');
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(canvas.getByLabelText('Choose listing photos'), file());
    await waitFor(() =>
      expect(canvas.getByRole('alert')).toHaveTextContent('at most 10 listing photos'),
    );
    await expect(canvas.getByRole('button', { name: 'Add listing photos' })).toBeEnabled();
  },
};

export const UnreadablePhoto: Story = {
  args: {
    product: { ...mockProduct, listingPhotos: undefined },
    uploadPhoto: fn(async () => [photo(1)]),
    prepareFile: async () => ({ ok: false, error: 'Invalid file type.' }),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.upload(canvas.getByLabelText('Choose listing photos'), file());
    await waitFor(() => expect(canvas.getByRole('alert')).toHaveTextContent('Invalid file type.'));
    await expect(args.uploadPhoto).not.toHaveBeenCalled();
  },
};

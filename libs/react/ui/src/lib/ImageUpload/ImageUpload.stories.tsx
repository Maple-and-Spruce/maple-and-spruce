import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, userEvent, waitFor, within } from 'storybook/test';
import { ImageUpload, type ImageUploadState } from './ImageUpload';

const meta = {
  component: ImageUpload,
  title: 'UI/ImageUpload',
  parameters: {
    layout: 'centered',
  },
  argTypes: {
    state: {
      control: 'object',
      description: 'Current upload state (discriminated union)',
    },
    existingImageUrl: {
      control: 'text',
      description: 'URL of existing image to display',
    },
    label: {
      control: 'text',
      description: 'Label text above the upload area',
    },
  },
  args: {
    onFileSelected: fn(),
    onRemove: fn(),
  },
} satisfies Meta<typeof ImageUpload>;

export default meta;
type Story = StoryObj<typeof ImageUpload>;

/**
 * Default idle state - shows the drop zone
 */
export const Idle: Story = {
  args: {
    state: { status: 'idle' } as ImageUploadState,
    label: 'Photo',
  },
};

/**
 * With an existing image URL - shows the image with remove button
 */
export const WithExistingImage: Story = {
  args: {
    state: { status: 'idle' } as ImageUploadState,
    existingImageUrl: 'https://picsum.photos/seed/existing/300/300',
    label: 'Photo',
  },
};

/**
 * Previewing a selected file before upload
 */
export const Previewing: Story = {
  args: {
    state: {
      status: 'previewing',
      previewUrl: 'https://picsum.photos/seed/preview/300/300',
      file: new File([''], 'test-image.jpg', { type: 'image/jpeg' }),
    } as ImageUploadState,
    label: 'Photo',
  },
};

/**
 * Upload in progress - shows loading spinner over image
 */
export const Uploading: Story = {
  args: {
    state: {
      status: 'uploading',
      previewUrl: 'https://picsum.photos/seed/uploading/300/300',
    } as ImageUploadState,
    label: 'Photo',
  },
};

/**
 * Upload completed successfully
 */
export const Success: Story = {
  args: {
    state: {
      status: 'success',
      url: 'https://picsum.photos/seed/success/300/300',
    } as ImageUploadState,
    label: 'Photo',
  },
};

/**
 * Upload failed - shows error message
 */
export const ErrorState: Story = {
  args: {
    state: {
      status: 'error',
      error: 'Upload failed: Network error. Please try again.',
      previewUrl: 'https://picsum.photos/seed/error/300/300',
    } as ImageUploadState,
    label: 'Photo',
  },
};

/**
 * User explicitly removed the image
 */
export const Removed: Story = {
  args: {
    state: { status: 'removed' } as ImageUploadState,
    existingImageUrl: 'https://picsum.photos/seed/removed/300/300',
    label: 'Photo',
  },
};

/**
 * Custom label text
 */
export const CustomLabel: Story = {
  args: {
    state: { status: 'idle' } as ImageUploadState,
    label: 'Artist Profile Photo',
  },
};

/**
 * Build a phone-sized photo in the browser: 4032x3024 with per-pixel noise so
 * it does not compress well, like a real camera image. PNG keeps it big.
 */
async function makePhoneSizedPhoto(): Promise<File> {
  const width = 4032;
  const height = 3024;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  const pixels = ctx.createImageData(width, height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    pixels.data[i] = (i * 7) % 256;
    pixels.data[i + 1] = Math.floor(Math.random() * 256);
    pixels.data[i + 2] = (i >> 10) % 256;
    pixels.data[i + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png')
  );
  if (!blob) throw new Error('no blob');
  return new File([blob], 'IMG_0001.png', { type: 'image/png' });
}

/**
 * A photo straight off a phone (well over the old 5 MB limit) is accepted,
 * shrunk to 2400px on its long edge and re-encoded as a JPEG before
 * `onFileSelected` sees it.
 */
export const ShrinksPhonePhoto: Story = {
  args: {
    state: { status: 'idle' } as ImageUploadState,
    label: 'Photo',
  },
  play: async ({ args, canvasElement }) => {
    const original = await makePhoneSizedPhoto();
    await expect(original.size).toBeGreaterThan(5 * 1024 * 1024);

    const input = canvasElement.querySelector<HTMLInputElement>(
      'input[type="file"]'
    );
    if (!input) throw new Error('no file input');
    await userEvent.upload(input, original);

    await waitFor(() => expect(args.onFileSelected).toHaveBeenCalledTimes(1), {
      timeout: 15000,
    });
    const [file, previewUrl] = (
      args.onFileSelected as ReturnType<typeof fn>
    ).mock.calls[0] as [File, string];

    await expect(file.type).toBe('image/jpeg');
    await expect(file.name).toBe('IMG_0001.jpg');
    await expect(file.size).toBeLessThan(5 * 1024 * 1024);
    await expect(file.size).toBeLessThan(original.size);
    await expect(previewUrl.startsWith('data:image/jpeg')).toBe(true);

    const bitmap = await createImageBitmap(file);
    await expect(bitmap.width).toBe(2400);
    await expect(bitmap.height).toBe(1800);
    bitmap.close();

    await expect(
      within(canvasElement).queryByRole('alert')
    ).not.toBeInTheDocument();
  },
};

/** A file that is not an image is refused with a message. */
export const RejectsNonImage: Story = {
  args: {
    state: { status: 'idle' } as ImageUploadState,
    label: 'Photo',
  },
  play: async ({ args, canvasElement }) => {
    const input = canvasElement.querySelector<HTMLInputElement>(
      'input[type="file"]'
    );
    if (!input) throw new Error('no file input');
    // `applyAccept: false` so the input's accept list does not filter it out
    // before the component's own check runs.
    await userEvent.upload(
      input,
      new File(['%PDF'], 'notes.pdf', { type: 'application/pdf' }),
      { applyAccept: false }
    );
    await expect(
      await within(canvasElement).findByText(/Invalid file type/)
    ).toBeInTheDocument();
    await expect(args.onFileSelected).not.toHaveBeenCalled();
  },
};

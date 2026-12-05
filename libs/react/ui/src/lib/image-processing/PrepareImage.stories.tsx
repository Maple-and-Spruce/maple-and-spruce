import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { expect, within } from 'storybook/test';
import { Box, Stack, Typography } from '@mui/material';
import {
  prepareImageWithThumbnail,
  type PreparedImageSet,
} from './prepare-image';

/**
 * Real-browser check of `prepareImage`. The unit spec stubs the canvas, so
 * this is where the actual encode, resize and transparency detection run.
 *
 * The source is drawn on a canvas (a noisy gradient, which compresses like a
 * photo does), so the story needs no image fixture.
 */

async function makeSource(
  width: number,
  height: number,
  transparent: boolean,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d context');
  if (!transparent) {
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#6B7B5E');
    gradient.addColorStop(1, '#D5D6C8');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  }
  // Noise, so the PNG source is photo-sized rather than trivially small.
  const block = 8;
  for (let y = 0; y < height; y += block) {
    for (let x = 0; x < width; x += block) {
      if (transparent && (x + y) % (block * 4) !== 0) continue;
      const v = Math.floor(Math.random() * 255);
      ctx.fillStyle = `rgba(${v}, ${255 - v}, ${(v * 7) % 255}, ${transparent ? 0.8 : 0.35})`;
      ctx.fillRect(x, y, block, block);
    }
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('encode failed'))),
      'image/png',
    ),
  );
}

const kb = (bytes: number): string => `${Math.round(bytes / 1024)} KB`;

function PrepareImageDemo({
  width,
  height,
  transparent,
}: {
  width: number;
  height: number;
  transparent: boolean;
}) {
  const [state, setState] = useState<
    | { status: 'working' }
    | { status: 'done'; sourceBytes: number; result: PreparedImageSet }
    | { status: 'error'; message: string }
  >({ status: 'working' });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const source = await makeSource(width, height, transparent);
      const result = await prepareImageWithThumbnail(source);
      if (!cancelled) {
        setState({ status: 'done', sourceBytes: source.size, result });
      }
    })().catch((err: unknown) => {
      if (!cancelled) setState({ status: 'error', message: String(err) });
    });
    return () => {
      cancelled = true;
    };
  }, [width, height, transparent]);

  if (state.status === 'working') return <Typography>Resizing…</Typography>;
  if (state.status === 'error') return <Typography>{state.message}</Typography>;

  const { full, thumbnail } = state.result;
  return (
    <Stack spacing={2}>
      <Typography>
        Source: {width}x{height} PNG, {kb(state.sourceBytes)}
      </Typography>
      {(['full', 'thumbnail'] as const).map((key) => {
        const img = key === 'full' ? full : thumbnail;
        return (
          <Box key={key}>
            <Typography data-testid={`${key}-summary`}>
              {key}: {img.width}x{img.height} {img.contentType}
            </Typography>
            <Typography data-testid={`${key}-bytes`} data-bytes={img.bytes}>
              {kb(img.bytes)}
            </Typography>
            <Box
              component="img"
              alt={`${key} output`}
              src={`data:${img.contentType};base64,${img.base64}`}
              sx={{ width: 200, display: 'block' }}
            />
          </Box>
        );
      })}
    </Stack>
  );
}

const meta = {
  title: 'UI/PrepareImage',
  component: PrepareImageDemo,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof PrepareImageDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

const bytesOf = (el: HTMLElement): number => Number(el.dataset['bytes']);

/** A landscape phone photo becomes a 1600 px JPEG and an 800 px thumbnail. */
export const ResizesLargePhoto: Story = {
  args: { width: 4032, height: 3024, transparent: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('full-summary', {}, { timeout: 15000 }),
    ).toHaveTextContent('full: 1600x1200 image/jpeg');
    await expect(canvas.getByTestId('thumbnail-summary')).toHaveTextContent(
      'thumbnail: 800x600 image/jpeg',
    );
    const full = bytesOf(canvas.getByTestId('full-bytes'));
    const thumb = bytesOf(canvas.getByTestId('thumbnail-bytes'));
    await expect(thumb).toBeLessThan(full);
  },
};

/** Portrait stays portrait: the long edge is the height. */
export const ResizesPortraitPhoto: Story = {
  args: { width: 3024, height: 4032, transparent: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByTestId('full-summary', {}, { timeout: 15000 }),
    ).toHaveTextContent('full: 1200x1600 image/jpeg');
  },
};

/** A transparent logo keeps its transparency instead of turning into JPEG. */
export const KeepsTransparency: Story = {
  args: { width: 2400, height: 1200, transparent: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const summary = await canvas.findByTestId(
      'full-summary',
      {},
      { timeout: 15000 },
    );
    await expect(summary).toHaveTextContent('full: 1600x800');
    await expect(summary.textContent).toMatch(/image\/(webp|png)$/);
  },
};

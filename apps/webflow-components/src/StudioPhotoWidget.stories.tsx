import type { Meta, StoryObj } from '@storybook/react';
import { expect, fireEvent, userEvent, waitFor, within } from 'storybook/test';
import { StudioPhotoWidget } from './StudioPhotoWidget';

/**
 * Free tool for makers: outline a piece in a real photo and put it on a plain
 * background. Runs in the browser, with no upload and no image generator.
 */
const meta: Meta<typeof StudioPhotoWidget> = {
  title: 'Webflow/StudioPhotoWidget',
  component: StudioPhotoWidget,
};
export default meta;

type Story = StoryObj<typeof StudioPhotoWidget>;

export const Empty: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText('Choose a photo')).toBeInTheDocument();
    await expect(
      canvas.queryByRole('button', { name: 'Something else' }),
    ).toBeNull();
  },
};

/** A copper disc on a brown table, drawn here so no photo has to be stored. */
async function discPhoto(): Promise<File> {
  const c = document.createElement('canvas');
  c.width = 400;
  c.height = 300;
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#8a7355';
  ctx.fillRect(0, 0, 400, 300);
  ctx.fillStyle = '#d08a5c';
  ctx.beginPath();
  ctx.arc(200, 150, 80, 0, Math.PI * 2);
  ctx.fill();
  const blob = await new Promise<Blob | null>((done) =>
    c.toBlob(done, 'image/png'),
  );
  return new File([blob as Blob], 'disc.png', { type: 'image/png' });
}

export const GuidedWalkthrough: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const answer = async (name: string): Promise<void> => {
      const button = await canvas.findByRole('button', { name });
      await waitFor(() => expect(button).toBeEnabled());
      await userEvent.click(button);
    };
    await userEvent.upload(
      canvas.getByLabelText('Choose a photo'),
      await discPhoto(),
    );
    await answer('Something else');
    await answer('Solid');
    const board = await canvas.findByLabelText(/Draw on it/);
    await expect(canvas.getByRole('button', { name: 'Done' })).toBeDisabled();

    // Tap eight points in a loose ring just outside the disc.
    const box = board.getBoundingClientRect();
    for (let i = 0; i < 8; i++) {
      const t = (i / 8) * Math.PI * 2;
      const at = {
        clientX: box.left + ((200 + 90 * Math.cos(t)) / 400) * box.width,
        clientY: box.top + ((150 + 90 * Math.sin(t)) / 300) * box.height,
        pointerId: 1,
        isPrimary: true,
        button: 0,
      };
      await fireEvent.pointerDown(board, at);
      await fireEvent.pointerUp(board, at);
    }
    await answer('Done');

    await canvas.findByText('Does the green line follow the edge?');
    await answer('Keep closer to my line');
    await answer('Looks good');
    await answer('No gaps left');
    await answer('No, this piece is finished');
    await answer('No, that is all of them');
    await answer('No, make my photo');

    const out = (await canvas.findByLabelText(
      'Your studio photo',
    )) as HTMLCanvasElement;
    const ctx = out.getContext('2d') as CanvasRenderingContext2D;
    await waitFor(() =>
      expect(ctx.getImageData(2, 2, 1, 1).data[2]).toBeGreaterThan(225),
    );
    const [r, , b] = ctx.getImageData(out.width / 2, out.height / 2, 1, 1).data;
    await expect(r).toBeGreaterThan(b + 60);
    await expect(
      canvas.getByRole('button', { name: 'Download photo' }),
    ).toBeEnabled();

    // Shown in its true proportions, however short the window is.
    const shown = out.getBoundingClientRect();
    await expect(shown.width / shown.height).toBeCloseTo(
      out.width / out.height,
      1,
    );

    // Back returns to the last question without losing the outline.
    await answer('Back');
    await canvas.findByText(/anything on top of a piece/);
    await answer('No, make my photo');
    await canvas.findByLabelText('Your studio photo');
  },
};

import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { ShareClass } from './ShareClass';

/**
 * "Bring a friend" on the registration confirmation. Browsers with a share
 * sheet get one button that opens it; the rest get text, email and Facebook
 * links. Each story sets `navigator.share` and the clipboard for its frame.
 */
const share = fn();
const writeText = fn();

function stubNavigator(shareImpl?: () => Promise<void>, copyFails = false): void {
  share.mockReset();
  if (shareImpl) share.mockImplementation(shareImpl);
  writeText.mockReset();
  writeText.mockImplementation(async () => {
    if (copyFails) throw new Error('denied');
  });
  Object.defineProperty(navigator, 'share', {
    configurable: true,
    value: shareImpl ? share : undefined,
  });
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
}

const LINK = 'https://mapleandsprucefolkarts.com/classes/pinata-workshop';

const meta: Meta<typeof ShareClass> = {
  title: 'Webflow/ShareClass',
  component: ShareClass,
  args: {
    cls: {
      classId: 'class-1',
      className: 'Piñata Workshop',
      slug: 'pinata-workshop',
      startsAt: '2030-05-14T22:00:00.000Z',
    },
  },
};
export default meta;

type Story = StoryObj<typeof ShareClass>;

export const ShareSheet: Story = {
  beforeEach: () => stubNavigator(async () => undefined),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Share this class' }));
    await expect(share).toHaveBeenCalledWith({
      title: 'Piñata Workshop',
      text: 'I just signed up for Piñata Workshop at Maple & Spruce on Tuesday, May 14. Want to join me?',
      url: expect.stringContaining(LINK),
    });
    await expect(canvas.queryByRole('link', { name: 'Facebook' })).toBeNull();
  },
};

/** Closing the sheet is not a failure: nothing changes. */
export const ShareSheetClosed: Story = {
  beforeEach: () =>
    stubNavigator(async () => {
      throw new DOMException('closed', 'AbortError');
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Share this class' }));
    await waitFor(() => expect(share).toHaveBeenCalled());
    await expect(
      canvas.getByRole('button', { name: 'Share this class' })
    ).toBeInTheDocument();
    await expect(canvas.queryByRole('link', { name: 'Facebook' })).toBeNull();
  },
};

/** The sheet is blocked (some in-app browsers): fall back to the links. */
export const ShareSheetBlocked: Story = {
  beforeEach: () =>
    stubNavigator(async () => {
      throw new DOMException('blocked', 'NotAllowedError');
    }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Share this class' }));
    await canvas.findByRole('link', { name: 'Facebook' });
  },
};

export const NoShareSheet: Story = {
  beforeEach: () => stubNavigator(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByRole('button', { name: 'Share this class' })
    ).toBeNull();
    await expect(
      canvas.getByRole('link', { name: 'Text' }).getAttribute('href')
    ).toContain('sms:');
    await expect(
      canvas.getByRole('link', { name: 'Email' }).getAttribute('href')
    ).toContain('mailto:');
    await userEvent.click(canvas.getByRole('button', { name: 'Copy link' }));
    await canvas.findByRole('button', { name: 'Link copied' });
    await expect(writeText).toHaveBeenCalledWith(expect.stringContaining(LINK));
  },
};

/** Copying is refused: show the link so it can be copied by hand. */
export const CopyRefused: Story = {
  beforeEach: () => stubNavigator(undefined, true),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Copy link' }));
    await expect(await canvas.findByText(new RegExp(LINK))).toBeInTheDocument();
  },
};

export const PrivateHours: Story = {
  args: {
    cls: {
      classId: 'class-2',
      className: 'Private Wheel Throwing',
      slug: 'private-wheel-throwing',
      privateHours: true,
    },
  },
  beforeEach: () => stubNavigator(async () => undefined),
};

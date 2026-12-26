import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { EmailOptOutView } from './EmailOptOutView';

const meta = {
  component: EmailOptOutView,
  title: 'Classes/EmailOptOutView',
  parameters: { layout: 'fullscreen' },
  args: { hasToken: true, optOutState: { status: 'idle' }, onOptOut: fn() },
} satisfies Meta<typeof EmailOptOutView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Opening the link does nothing by itself; the button does. */
export const Ask: Story = {
  play: async ({ canvasElement, args }) => {
    await expect(args.onOptOut).not.toHaveBeenCalled();
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Stop these emails' })
    );
    await expect(args.onOptOut).toHaveBeenCalledOnce();
  },
};

export const Stopping: Story = {
  args: { optOutState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('button')).toBeDisabled();
  },
};

export const Done: Story = {
  args: { optOutState: { status: 'success', data: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Done\./)).toBeInTheDocument();
    await expect(canvas.queryByRole('button')).not.toBeInTheDocument();
  },
};

export const Failed: Story = {
  args: { optOutState: { status: 'error', error: 'This link is not valid.' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('This link is not valid.');
    await expect(canvas.getByRole('button', { name: 'Stop these emails' })).toBeEnabled();
  },
};

export const IncompleteLink: Story = {
  args: { hasToken: false },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('This link is incomplete');
    await expect(canvas.queryByRole('button')).not.toBeInTheDocument();
  },
};

import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { CraftClubMember, CraftClubMemberStatus } from '@maple/ts/domain';
import { CopyActiveEmailsButton } from './CopyActiveEmailsButton';

const member = (name: string, status: CraftClubMemberStatus): CraftClubMember => ({
  id: name,
  email: `${name}@example.com`,
  status,
  createdAt: new Date('2030-01-01T00:00:00Z'),
  updatedAt: new Date('2030-01-01T00:00:00Z'),
});

const everyStatus = [
  member('olive', 'active'),
  member('requested', 'requested'),
  member('approved', 'approved'),
  member('past-due', 'past_due'),
  member('paused', 'paused'),
  member('cancelled', 'cancelled'),
  member('robin', 'active'),
];

const meta = {
  component: CopyActiveEmailsButton,
  title: 'CraftClub/CopyActiveEmailsButton',
  args: { allMembersState: { status: 'success', data: everyStatus } },
} satisfies Meta<typeof CopyActiveEmailsButton>;

export default meta;
type Story = StoryObj<typeof meta>;

/** `navigator.clipboard` is getter-only in the test browser, so define it. */
function stubClipboard(writeText: () => Promise<void>) {
  const spy = fn(writeText);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: spy },
    configurable: true,
  });
  return spy;
}

export const CopiesOnlyActive: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const writeText = stubClipboard(async () => undefined);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Copy active emails (2)' })
    );
    await expect(writeText).toHaveBeenCalledWith(
      'olive@example.com, robin@example.com'
    );
    await expect(await canvas.findByText('Copied!')).toBeInTheDocument();
    // Goes back, so it can be used again.
    await expect(
      await canvas.findByText('Copy active emails (2)', {}, { timeout: 4000 })
    ).toBeInTheDocument();
  },
};

export const CopyFails: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    stubClipboard(async () => {
      throw new Error('denied');
    });
    await userEvent.click(canvas.getByRole('button'));
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Could not copy the emails'
    );
    await expect(canvas.queryByText('Copied!')).toBeNull();
  },
};

export const NoneActive: Story = {
  args: {
    allMembersState: { status: 'success', data: [member('paused', 'paused')] },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Copy active emails (0)' })
    ).toBeDisabled();
  },
};

/** Not known yet is not zero: no count until it has loaded. */
export const Loading: Story = {
  args: { allMembersState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Copy active emails' })
    ).toBeDisabled();
  },
};

export const LoadFailed: Story = {
  args: { allMembersState: { status: 'error', error: 'unavailable' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button')).toBeDisabled();
    await expect(canvas.getByRole('alert')).toHaveTextContent(
      'Could not load the active members'
    );
  },
};

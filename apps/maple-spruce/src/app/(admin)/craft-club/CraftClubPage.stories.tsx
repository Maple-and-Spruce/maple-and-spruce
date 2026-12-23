import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { CraftClubMemberStatus } from '@maple/ts/domain';
import CraftClubPage from './page';

const members = (
  [
    ['Olive Thompson', 'olive@example.com', 'active'],
    ['Robin Ashfield', 'robin@example.com', 'active'],
    ['Test Pastdue', 'pastdue@example.com', 'past_due'],
    ['Test Paused', 'paused@example.com', 'paused'],
  ] satisfies [string, string, CraftClubMemberStatus][]
).map(([name, email, status]) => ({
  id: email,
  name,
  email,
  status,
  approvedAt: '2030-01-02T12:00:00Z',
  createdAt: '2030-01-01T12:00:00Z',
  updatedAt: '2030-01-02T12:00:00Z',
}));

const meta = {
  component: CraftClubPage,
  title: 'CraftClub/CraftClubPage',
  parameters: { layout: 'padded' },
  // Answers getCraftClubMembers as the server does: filtered by status.
  beforeEach: () => {
    const realFetch = window.fetch;
    window.fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.includes('getCraftClubMembers')) return realFetch(input, init);
      const { status } = JSON.parse(String(init?.body)).data;
      return Response.json({
        result: { members: members.filter((m) => !status || m.status === status) },
      });
    };
    return () => {
      window.fetch = realFetch;
    };
  },
} satisfies Meta<typeof CraftClubPage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AllMembers: Story = {};

/** The button copies every active member even when the table shows others. */
export const CopiesActiveEmailsWhileFiltered: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('olive@example.com');

    await userEvent.click(canvas.getByRole('combobox'));
    await userEvent.click(
      await within(document.body).findByRole('option', { name: 'Paused' })
    );
    await canvas.findByText('paused@example.com');
    await waitFor(() =>
      expect(canvas.queryByText('olive@example.com')).toBeNull()
    );

    const writeText = fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    await userEvent.click(
      canvas.getByRole('button', { name: 'Copy active emails (2)' })
    );
    await expect(writeText).toHaveBeenCalledWith(
      'olive@example.com, robin@example.com'
    );
  },
};

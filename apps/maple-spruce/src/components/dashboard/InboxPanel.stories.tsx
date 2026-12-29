import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { InboxDoneItem, InboxItem } from '@maple/ts/domain';
import { InboxPanel, type InboxPanelProps } from './InboxPanel';
import { FIXTURE_NOW, fixtureInboxItems } from './dashboard-fixtures';

const hope = (name: string, day: number): InboxItem => ({
  key: `hope-unsubmitted:les-${day}`,
  kind: 'hope-unsubmitted',
  title: name,
  detail: `Taught Oct ${day}, 2026, not yet claimed · in no block`,
  href: '/hope',
  actionLabel: 'Submit',
  occurredAt: new Date(2026, 9, day, 16).toISOString(),
  urgent: false,
});

const done: InboxDoneItem[] = [
  {
    item: {
      key: 'registration-note:reg-sage',
      kind: 'registration-note',
      title: 'Spoon Carving',
      detail: '“Left-handed” · Sage Whitcombe',
      href: '/classes/cls-spoon/roster',
      actionLabel: 'Read',
      occurredAt: new Date(2026, 9, 8).toISOString(),
      urgent: false,
    },
    reason: 'cleared',
    at: new Date(2026, 9, 12, 9).toISOString(),
  },
];

/** Marks done and puts back the way `useInbox` does. All people are invented. */
function PanelWithState(props: InboxPanelProps) {
  const [inbox, setInbox] = useState(props.inboxState);
  const [finished, setFinished] = useState(props.doneState);
  return (
    <InboxPanel
      {...props}
      inboxState={inbox}
      doneState={finished}
      onDismiss={(key) => {
        props.onDismiss(key);
        setInbox((s) =>
          s.status === 'success' ? { ...s, data: s.data.filter((i) => i.key !== key) } : s
        );
      }}
      onRestore={(key) => {
        props.onRestore(key);
        setFinished((s) =>
          s.status === 'success' ? { ...s, data: s.data.filter((d) => d.item.key !== key) } : s
        );
      }}
    />
  );
}

/** The inbox page. */
const meta = {
  component: InboxPanel,
  title: 'Dashboard/InboxPanel',
  parameters: { layout: 'padded', nextjs: { appDirectory: true } },
  render: (args) => <PanelWithState {...args} />,
  args: {
    inboxState: {
      status: 'success',
      data: [...fixtureInboxItems, hope('Olive Thompson', 6), hope('Milo Fairbanks', 7)],
    },
    doneState: { status: 'success', data: done },
    now: FIXTURE_NOW,
    onDismiss: fn(),
    onRestore: fn(),
  },
} satisfies Meta<typeof InboxPanel>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ToDo: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'To do 9' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(
      canvas.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    ).toEqual(['2 new inquiries', '2 Hope claims to submit']);

    const claims = canvas.getByRole('region', { name: '2 Hope claims to submit' });
    await userEvent.click(within(claims).getByRole('button', { name: 'Mark all done' }));
    await expect(args.onDismiss).toHaveBeenCalledTimes(2);
    await expect(canvas.getByRole('button', { name: 'To do 7' })).toBeInTheDocument();
    await expect(canvas.queryByText('Olive Thompson')).not.toBeInTheDocument();
  },
};

export const Done: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Done' }));
    await expect(
      canvas.getByText('Cleared itself after 45 days, 2 days ago')
    ).toBeInTheDocument();
    await userEvent.click(canvas.getByRole('button', { name: 'Put back: Spoon Carving' }));
    await expect(args.onRestore).toHaveBeenCalledWith('registration-note:reg-sage');
    await expect(canvas.getByText('Nothing marked done lately')).toBeInTheDocument();
  },
};

export const Empty: Story = {
  args: { inboxState: { status: 'success', data: [] } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('All caught up')).toBeInTheDocument();
  },
};

export const Loading: Story = {
  args: { inboxState: { status: 'idle' }, doneState: { status: 'idle' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement.querySelector('[aria-busy="true"]')).not.toBeNull();
    await expect(canvas.queryByText('All caught up')).not.toBeInTheDocument();
  },
};

export const LoadError: Story = {
  name: 'Error',
  args: { inboxState: { status: 'error', error: 'unavailable' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('unavailable');
    await expect(canvas.queryByText('All caught up')).not.toBeInTheDocument();
  },
};

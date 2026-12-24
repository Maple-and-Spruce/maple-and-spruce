import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, within, userEvent } from 'storybook/test';
import { SyncConflictDataTable } from './SyncConflictDataTable';
import {
  mockSyncConflicts,
  mockPendingConflicts,
  mockResolvedConflicts,
  mockQuantityMismatchConflict,
  mockPriceMismatchConflict,
  mockMissingExternalConflict,
  mockMissingLocalConflict,
} from '@maple/react/storybook-fixtures';

const meta = {
  component: SyncConflictDataTable,
  title: 'Sync/SyncConflictDataTable',
  parameters: {
    layout: 'fullscreen',
  },
  args: {
    onResolve: fn(),
  },
} satisfies Meta<typeof SyncConflictDataTable>;

export default meta;
type Story = StoryObj<typeof SyncConflictDataTable>;

/**
 * Loading state - shows loading skeleton
 */
export const Loading: Story = {
  args: {
    conflictsState: { status: 'loading' },
  },
};

/**
 * Empty state - no conflicts (all in sync)
 */
export const Empty: Story = {
  args: {
    conflictsState: { status: 'success', data: [] },
  },
};

/**
 * With all conflict types - mixed pending and resolved
 */
export const WithConflicts: Story = {
  args: {
    conflictsState: { status: 'success', data: mockSyncConflicts },
  },
};

/**
 * Only pending conflicts - action buttons visible
 */
export const PendingOnly: Story = {
  args: {
    conflictsState: { status: 'success', data: mockSyncConflicts },
    filteredConflicts: mockPendingConflicts,
  },
};

/**
 * Only resolved conflicts - no action buttons
 */
export const ResolvedOnly: Story = {
  args: {
    conflictsState: { status: 'success', data: mockSyncConflicts },
    filteredConflicts: mockResolvedConflicts,
  },
};

/**
 * Quantity mismatch conflicts
 */
export const QuantityMismatch: Story = {
  args: {
    conflictsState: {
      status: 'success',
      data: [mockQuantityMismatchConflict],
    },
  },
};

/**
 * Price mismatch conflicts
 */
export const PriceMismatch: Story = {
  args: {
    conflictsState: {
      status: 'success',
      data: [mockPriceMismatchConflict],
    },
  },
};

/**
 * Missing external conflicts (deleted from Square)
 */
export const MissingExternal: Story = {
  args: {
    conflictsState: {
      status: 'success',
      data: [mockMissingExternalConflict],
    },
  },
};

/**
 * Missing local conflicts (not tracked in Firestore)
 */
export const MissingLocal: Story = {
  args: {
    conflictsState: {
      status: 'success',
      data: [mockMissingLocalConflict],
    },
  },
};

/**
 * Error state - shows error message
 */
export const ErrorState: Story = {
  args: {
    conflictsState: { status: 'error', error: 'Failed to load sync conflicts' },
  },
};

// ============ Interaction Tests ============

/**
 * Click resolve button - opens resolution dialog
 */
export const ClickToResolve: Story = {
  args: {
    conflictsState: { status: 'success', data: mockPendingConflicts },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);

    // One per pending row; each resolves the conflict in its own row.
    await expect(canvas.getAllByRole('button', { name: 'Resolve' })).toHaveLength(
      mockPendingConflicts.length
    );
    const first = mockPendingConflicts[0];
    const row = canvas
      .getAllByRole('row')
      .find((r) => r.textContent?.includes(first.localState.name || first.externalState.name));
    await userEvent.click(within(row as HTMLElement).getByRole('button', { name: 'Resolve' }));
    await expect(args.onResolve).toHaveBeenCalledWith(first);
  },
};

/**
 * Sort by detected date column
 */
export const SortByDate: Story = {
  args: {
    conflictsState: { status: 'success', data: mockSyncConflicts },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // Newest first to begin with; a click turns it round.
    const detectedHeader = canvas.getByRole('columnheader', { name: /detected/i });
    await expect(detectedHeader).toHaveAttribute('aria-sort', 'descending');
    await userEvent.click(within(detectedHeader).getByRole('button'));
    await expect(detectedHeader).toHaveAttribute('aria-sort', 'ascending');
  },
};

/**
 * Sort by type column
 */
export const SortByType: Story = {
  args: {
    conflictsState: { status: 'success', data: mockSyncConflicts },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    // Find the "Type" column header and click to sort
    const typeHeader = canvas.getByRole('columnheader', { name: /type/i });
    await userEvent.click(within(typeHeader).getByRole('button'));

    // Verify sort indicator appears
    await expect(typeHeader).toHaveAttribute('aria-sort');
  },
};

/**
 * Resolved conflicts don't show resolve button
 */
export const ResolvedNoAction: Story = {
  args: {
    conflictsState: { status: 'success', data: mockResolvedConflicts },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(canvas.queryByRole('button', { name: 'Resolve' })).not.toBeInTheDocument();
  },
};

/** A tab with nothing in it is not "everything is in sync". */
export const NoneWithThisStatus: Story = {
  args: {
    conflictsState: { status: 'success', data: mockResolvedConflicts },
    filteredConflicts: [],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No conflicts with this status')).toBeInTheDocument();
    await expect(canvas.queryByText('No sync conflicts')).not.toBeInTheDocument();
  },
};

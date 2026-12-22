import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Box, Button, Chip, Menu, MenuItem } from '@mui/material';
import { DataTable, type DataTableColumn, type DataTableProps } from './DataTable';

interface Tree {
  id: string;
  name: string;
  height: number;
  planted: string;
}

const NAMES = ['Birch', 'Ash', 'Cherry', 'Willow', 'Maple', 'Spruce', 'Oak'];
const trees = (count: number): Tree[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `tree-${i}`,
    name: `${NAMES[i % NAMES.length]} ${i + 1}`,
    height: ((i * 37) % 90) + 10,
    planted: `Row ${i + 1}`,
  }));

/** Holds its own state, like an invoice's "Mark paid" menu. */
function RowMenu({ tree }: { tree: Tree }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  return (
    <>
      <Button size="small" onClick={(e) => setAnchor(e.currentTarget)}>
        More for {tree.name}
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        <MenuItem>Water</MenuItem>
      </Menu>
    </>
  );
}

const makeColumns = (): DataTableColumn<Tree>[] => [
  { accessorKey: 'name', header: 'Name', size: 150 },
  {
    accessorKey: 'height',
    header: 'Height',
    size: 160,
    cell: ({ row }) => `${row.original.height} ft`,
  },
  { accessorKey: 'planted', header: 'Planted', size: 220, enableSorting: false },
  {
    id: 'health',
    header: 'Health',
    size: 260,
    enableSorting: false,
    cell: () => <Chip label="Growing" size="small" />,
  },
  {
    id: 'menu',
    header: 'Actions',
    size: 170,
    enableSorting: false,
    meta: { align: 'right', hideHeader: true },
    cell: ({ row }) => <RowMenu tree={row.original} />,
  },
];
const columns = makeColumns();

const TreeTable = (props: DataTableProps<Tree>) => <DataTable<Tree> {...props} />;

const meta = {
  component: TreeTable,
  title: 'UI/DataTable',
  parameters: { layout: 'padded' },
  args: {
    label: 'Trees',
    rowsState: { status: 'success', data: trees(7) },
    columns,
    getRowId: (row) => row.id,
    initialSort: { id: 'name', desc: false },
    pinned: { start: ['name'], end: ['menu'] },
    emptyMessage: 'No trees yet.',
  },
} satisfies Meta<typeof TreeTable>;

export default meta;
type Story = StoryObj<typeof meta>;

const bodyRows = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLTableRowElement>('tbody tr'));
const heights = (root: HTMLElement) =>
  bodyRows(root).map((r) => Number(r.cells[1].textContent?.replace(' ft', '')));

/** Sorting works from the keyboard and is announced. */
export const SortsFromTheKeyboard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('table', { name: 'Trees' })).toBeInTheDocument();
    const name = canvas.getByRole('columnheader', { name: 'Name' });
    const height = canvas.getByRole('columnheader', { name: 'Height' });
    await expect(name).toHaveAttribute('aria-sort', 'ascending');

    within(height).getByRole('button').focus();
    await userEvent.keyboard('{Enter}');
    await expect(height).toHaveAttribute('aria-sort', 'descending');
    await expect(name).not.toHaveAttribute('aria-sort');
    const descending = heights(canvasElement);
    await expect(descending).toEqual([...descending].sort((a, b) => b - a));

    // Flips every time; a third click never drops the sort.
    await userEvent.keyboard('{Enter}');
    await expect(height).toHaveAttribute('aria-sort', 'ascending');
    await userEvent.keyboard('{Enter}');
    await expect(height).toHaveAttribute('aria-sort', 'descending');

    await expect(
      within(canvas.getByRole('columnheader', { name: 'Planted' })).queryByRole('button')
    ).toBeNull();
    await expect(canvas.getByRole('columnheader', { name: 'Actions' })).toHaveTextContent('');
  },
};

const pinnedEdges = (root: HTMLElement) => {
  const scroller = root.querySelector('.MuiTableContainer-root') as HTMLElement;
  scroller.scrollLeft = 10_000;
  const box = scroller.getBoundingClientRect();
  const { cells } = bodyRows(root)[0];
  const first = cells[0].getBoundingClientRect();
  const last = cells[cells.length - 1];
  return {
    scrolled: scroller.scrollLeft > 0,
    startInView: Math.abs(first.left - box.left) < 2,
    endPosition: getComputedStyle(last).position,
  };
};

/** Scrolled hard right, the name is still there and nothing shows through it. */
export const PinsBothSides: Story = {
  decorators: [(Story) => <Box sx={{ width: 700 }}><Story /></Box>],
  play: async ({ canvasElement }) => {
    const edges = pinnedEdges(canvasElement);
    await expect(edges).toEqual({ scrolled: true, startInView: true, endPosition: 'sticky' });
    for (const cell of canvasElement.querySelectorAll('[data-pinned="true"]')) {
      const { opacity, backgroundColor } = getComputedStyle(cell);
      await expect(opacity).toBe('1');
      await expect(backgroundColor).toMatch(/^rgb\(/);
    }
  },
};

/** On a phone, pinning both sides would cover every column between them. */
export const PinsOnlyTheStartOnAPhone: Story = {
  decorators: [(Story) => <Box sx={{ width: 358 }}><Story /></Box>],
  play: async ({ canvasElement }) => {
    const edges = pinnedEdges(canvasElement);
    await expect(edges).toEqual({ scrolled: true, startInView: true, endPosition: 'static' });
  },
};

/** A re-render with new column objects must not close a menu someone has open. */
export const MenusStayOpenWhenTheTableRerenders: Story = {
  render: function Rerendering(args) {
    const [count, setCount] = useState(0);
    return (
      <>
        <button type="button" data-testid="rerender" onClick={() => setCount(count + 1)}>
          Rendered {count}
        </button>
        <TreeTable {...args} columns={makeColumns()} />
      </>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('button', { name: 'More for Ash 2' }));
    // Wait out the opening fade, so what follows is about the re-render alone.
    await waitFor(() => expect(page.getByRole('menuitem', { name: 'Water' })).toBeVisible());
    const item = page.getByRole('menuitem', { name: 'Water' });
    canvas.getByTestId('rerender').click();
    await canvas.findByText('Rendered 1');
    // The same element, not a reopened menu.
    await expect(item).toBeVisible();
  },
};

/** Pages appear past 25 rows, and a reload keeps the reader's place. */
export const PagesAndKeepsItsPlace: Story = {
  render: function Reloading(args) {
    const [rows, setRows] = useState(trees(60));
    return (
      <>
        <Button onClick={() => setRows(trees(60))}>Reload</Button>
        <Button onClick={() => setRows(trees(30))}>Shorten</Button>
        <TreeTable {...args} rowsState={{ status: 'success', data: rows }} />
      </>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('1–25 of 60')).toBeInTheDocument();
    const next = canvas.getByRole('button', { name: /next page/i });
    await userEvent.click(next);
    await userEvent.click(next);
    await expect(canvas.getByText('51–60 of 60')).toBeInTheDocument();
    await expect(bodyRows(canvasElement)).toHaveLength(10);

    await userEvent.click(canvas.getByRole('button', { name: 'Reload' }));
    await expect(canvas.getByText('51–60 of 60')).toBeInTheDocument();
    // Page 3 no longer exists, so it lands on the last one that does.
    await userEvent.click(canvas.getByRole('button', { name: 'Shorten' }));
    await expect(canvas.getByText('26–30 of 30')).toBeInTheDocument();
    await expect(bodyRows(canvasElement)).toHaveLength(5);

    // Sorting starts again from the top.
    await userEvent.click(canvas.getByRole('button', { name: 'Height' }));
    await waitFor(() => expect(canvas.getByText('1–25 of 30')).toBeInTheDocument());
  },
};

export const Highlighted: Story = {
  args: { highlightedRowId: 'tree-2' },
  play: async ({ canvasElement }) => {
    const row = within(canvasElement).getByText('Cherry 3').closest('tr') as HTMLTableRowElement;
    await expect(row).toHaveAttribute('aria-current', 'true');
    await expect(getComputedStyle(row.cells[0]).backgroundImage).toContain('gradient');
  },
};

export const Loading: Story = {
  args: { rowsState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('table')).toHaveAttribute('aria-busy', 'true');
    await expect(canvasElement.querySelector('.MuiSkeleton-root')).not.toBeNull();
    await expect(canvas.queryByText('No trees yet.')).toBeNull();
  },
};

export const Empty: Story = {
  args: { rowsState: { status: 'success', data: [] } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('No trees yet.')).toBeVisible();
  },
};

export const LoadFailed: Story = {
  args: { rowsState: { status: 'error', error: 'Could not load trees' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not load trees');
    await expect(canvas.queryByText('No trees yet.')).toBeNull();
  },
};

'use client';

import { useState, type ReactElement, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Paper,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  Typography,
  type SxProps,
  type Theme,
} from '@mui/material';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import {
  columnPinningFeature,
  columnSizingFeature,
  columnVisibilityFeature,
  createPaginatedRowModel,
  createSortedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_text,
  tableFeatures,
  useTable,
  type Column,
  type ColumnDef,
  type PaginationState,
  type RowData,
  type SortingState,
} from '@tanstack/react-table';
import type { RequestState } from '@maple/ts/domain';
import { borders, radii, shadows, surfaces } from '@maple/react/theme';

/** Rows per page unless the reader picks another size. */
export const DATA_TABLE_PAGE_SIZE = 25;

const PAGE_SIZES = [DATA_TABLE_PAGE_SIZE, 50, 100];
const SKELETON_ROWS = 4;

/** Scrolling space that must stay visible between the two pinned sides. */
const MIN_SCROLLING_WIDTH = 240;

interface DataTableColumnMeta {
  align?: 'left' | 'right';
  /** Keep the header for screen readers but do not draw it, as for a menu column. */
  hideHeader?: boolean;
  /**
   * Drawn in the header instead of its text, such as a tick-all box. Give it
   * its own label. The column cannot also be sorted.
   */
  headerContent?: ReactNode;
}

const features = tableFeatures({
  columnMeta: {} as DataTableColumnMeta,
  columnVisibilityFeature,
  columnSizingFeature,
  columnPinningFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, text: sortFn_text },
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
});

type Features = typeof features;

/**
 * A TanStack Table column. `header` must be text, since it is also the
 * column's spoken name. `cell` is called as a plain function, so it cannot use
 * hooks itself; return a component that does.
 */
// oxlint-disable-next-line typescript/no-explicit-any -- each column has its own value type
export type DataTableColumn<TRow extends RowData> = ColumnDef<Features, TRow, any> & {
  header: string;
};

export interface DataTableProps<TRow extends RowData> {
  /** The table's name for screen readers. */
  label: string;
  rowsState: RequestState<TRow[]>;
  columns: DataTableColumn<TRow>[];
  getRowId: (row: TRow) => string;
  initialSort: { id: string; desc: boolean };
  /** Column ids that stay in view while the rest scroll sideways. */
  pinned?: { start?: string[]; end?: string[] };
  emptyMessage: string;
  /** Controls shown above the rows. */
  toolbar?: ReactNode;
  /** Shown highlighted, such as the row a link pointed at. */
  highlightedRowId?: string | null;
  initialPageIndex?: number;
  dense?: boolean;
}

/**
 * The one table for the admin app: TanStack Table for sorting, pages and
 * pinning, drawn with MUI.
 *
 * Pinned cells sit on top of the scrolling ones, so every cell background here
 * is opaque and tints are layered over it. Check any change to that with the
 * table scrolled hard right, the one state where a mistake shows.
 */
export function DataTable<TRow extends RowData>({
  label,
  rowsState,
  columns,
  getRowId,
  initialSort,
  pinned,
  emptyMessage,
  toolbar,
  highlightedRowId,
  initialPageIndex = 0,
  dense = false,
}: DataTableProps<TRow>): ReactElement {
  const rows = rowsState.status === 'success' ? rowsState.data : NO_ROWS;
  const [sorting, setSorting] = useState<SortingState>([initialSort]);
  const [page, setPage] = useState<PaginationState>({
    pageIndex: initialPageIndex,
    pageSize: DATA_TABLE_PAGE_SIZE,
  });
  // A reload keeps the reader's page, unless the list is now too short for it.
  const lastPage = Math.max(0, Math.ceil(rows.length / page.pageSize) - 1);
  const pagination = { ...page, pageIndex: Math.min(page.pageIndex, lastPage) };

  const table = useTable({
    features,
    data: rows as TRow[],
    columns,
    getRowId,
    state: { sorting, pagination },
    onSortingChange: (update) => {
      setSorting(update);
      setPage((current) => ({ ...current, pageIndex: 0 }));
    },
    onPaginationChange: setPage,
    autoResetPageIndex: false,
    // A click flips the order. It never removes the sort, which would leave
    // rows in load order looking as if they were sorted.
    enableSortingRemoval: false,
    initialState: {
      columnPinning: { start: pinned?.start ?? [], end: pinned?.end ?? [] },
    },
  });

  if (rowsState.status === 'error') {
    return <Alert severity="error">{rowsState.error}</Alert>;
  }

  const isLoading = rowsState.status !== 'success';
  const pinEndFrom =
    table.getStartTotalSize() + table.getEndTotalSize() + MIN_SCROLLING_WIDTH;
  const cellSx = (column: Column<Features, TRow, unknown>): SxProps<Theme> => ({
    width: column.getSize(),
    ...pinnedSx(column, pinEndFrom),
  });
  const leafColumns = table.getVisibleLeafColumns();

  return (
    <Paper
      elevation={0}
      sx={{
        borderRadius: `${radii.lg}px`,
        border: `1px solid ${borders.default}`,
        boxShadow: shadows.sm,
        overflow: 'hidden',
      }}
    >
      {toolbar && <Box sx={{ px: 1.5, py: 1 }}>{toolbar}</Box>}
      <TableContainer
        sx={{ border: 0, borderRadius: 0, containerType: 'inline-size' }}
      >
        <Table
          aria-label={label}
          aria-busy={isLoading}
          size={dense ? 'small' : 'medium'}
          sx={{ tableLayout: 'fixed', minWidth: table.getTotalSize() }}
        >
          <TableHead>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                {group.headers.map(({ id, column }) => (
                  <TableCell
                    key={id}
                    align={column.columnDef.meta?.align}
                    aria-label={
                      column.columnDef.meta?.hideHeader
                        ? (column.columnDef.header as string)
                        : undefined
                    }
                    data-pinned={column.getIsPinned() ? 'true' : undefined}
                    sortDirection={column.getIsSorted()}
                    sx={[
                      { backgroundColor: surfaces.tableHeader },
                      cellSx(column) as object,
                    ]}
                  >
                    <HeaderContent column={column} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableHead>
          <TableBody>
            {isLoading &&
              Array.from({ length: SKELETON_ROWS }, (_, i) => (
                <TableRow key={i}>
                  {leafColumns.map((column) => (
                    <TableCell key={column.id} sx={cellSx(column)}>
                      <Skeleton variant="text" />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            {!isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={leafColumns.length}>
                  {/* Sized to the visible width, so the message is not centred off screen. */}
                  <Typography
                    variant="body2"
                    color="textSecondary"
                    sx={{
                      position: 'sticky',
                      left: 16,
                      width: 'calc(100cqw - 32px)',
                      py: 4,
                      textAlign: 'center',
                    }}
                  >
                    {emptyMessage}
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {table.getRowModel().rows.map((row) => {
              const highlighted = row.id === highlightedRowId;
              return (
                <TableRow
                  key={row.id}
                  aria-current={highlighted || undefined}
                  sx={rowTintSx(highlighted)}
                >
                  {row.getVisibleCells().map((cell) => {
                    const { cell: render, meta } = cell.column.columnDef;
                    return (
                      <TableCell
                        key={cell.id}
                        align={meta?.align}
                        data-pinned={cell.column.getIsPinned() ? 'true' : undefined}
                        sx={[
                          { backgroundColor: surfaces.paper, overflowWrap: 'anywhere' },
                          cellSx(cell.column) as object,
                        ]}
                      >
                        {/* Called, not mounted: new column objects on a re-render
                            must not remount cells and close an open menu. */}
                        {typeof render === 'function'
                          ? render(cell.getContext())
                          : (cell.getValue() as ReactNode)}
                      </TableCell>
                    );
                  })}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      {rows.length > DATA_TABLE_PAGE_SIZE && (
        <TablePagination
          component="div"
          count={rows.length}
          page={pagination.pageIndex}
          rowsPerPage={pagination.pageSize}
          rowsPerPageOptions={PAGE_SIZES}
          onPageChange={(_event, index) => table.setPageIndex(index)}
          onRowsPerPageChange={(event) =>
            setPage({ pageIndex: 0, pageSize: Number(event.target.value) })
          }
        />
      )}
    </Paper>
  );
}

/** One stable empty list, so a table that is still loading does not rebuild every render. */
const NO_ROWS: never[] = [];

function HeaderContent<TRow extends RowData>({
  column,
}: {
  column: Column<Features, TRow, unknown>;
}): ReactElement {
  const name = column.columnDef.header as string;
  if (column.columnDef.meta?.hideHeader) return <></>;
  if (column.columnDef.meta?.headerContent) return <>{column.columnDef.meta.headerContent}</>;
  if (!column.getCanSort()) return <>{name}</>;

  const sorted = column.getIsSorted();
  return (
    <TableSortLabel
      active={!!sorted}
      direction={sorted || column.getFirstSortDir()}
      onClick={() => column.toggleSorting()}
      // Unsorted columns show a neutral icon, always: MUI's default is nothing
      // until hover, and a faint arrow would read as a sort already applied.
      {...(!sorted && { IconComponent: UnfoldMoreIcon })}
      sx={{ '&:not(.Mui-active) .MuiTableSortLabel-icon': { opacity: 0.35 } }}
    >
      {name}
    </TableSortLabel>
  );
}

/** Hover and highlight are drawn over the opaque cell colour, so pinned cells stay solid. */
function rowTintSx(highlighted: boolean): SxProps<Theme> {
  const tint = (color: string) => ({
    '& > td': { backgroundImage: `linear-gradient(${color}, ${color})` },
  });
  return (theme) =>
    highlighted
      ? tint(theme.palette.action.selected)
      : { '&:hover': tint(surfaces.hover) };
}

/**
 * Keeps a pinned column in view. The end side is only pinned when the table is
 * wide enough: on a phone both sides together would cover everything between.
 */
function pinnedSx<TRow extends RowData>(
  column: Column<Features, TRow, unknown>,
  pinEndFrom: number
): object {
  const side = column.getIsPinned();
  if (side === 'start') {
    return {
      position: 'sticky',
      left: column.getStart('start'),
      zIndex: 1,
      boxShadow: `4px 0 4px -4px ${borders.strong}`,
    };
  }
  if (side === 'end') {
    return {
      [`@container (min-width: ${pinEndFrom}px)`]: {
        position: 'sticky',
        right: column.getAfter('end'),
        zIndex: 1,
        boxShadow: `-4px 0 4px -4px ${borders.strong}`,
      },
    };
  }
  return {};
}

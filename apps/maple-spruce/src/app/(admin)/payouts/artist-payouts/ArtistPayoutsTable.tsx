'use client';

import { useMemo } from 'react';
import { Alert, Button, Chip, Typography } from '@mui/material';
import type { Payout, RequestState } from '@maple/ts/domain';
import { DataTable, type DataTableColumn } from '@maple/react/ui/data-table';

interface ArtistPayoutsTableProps {
  payoutsState: RequestState<Payout[]>;
  /** Artist id to name. An id not in it is shown as it is. */
  artistNames: ReadonlyMap<string, string>;
  onMarkPaid: (payout: Payout) => void;
}

const dollarFormat = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});

function formatDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function dollars(
  key: 'totalSales' | 'totalCommission' | 'amountOwed',
  header: string,
  size: number
): DataTableColumn<Payout> {
  return {
    accessorKey: key,
    header,
    size,
    cell: ({ row }) => (
      <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        {dollarFormat.format(row.original[key])}
      </Typography>
    ),
  };
}

/**
 * The payouts in view, newest period first, with Mark Paid on those still owed.
 * What is owed comes before how it was worked out, so it stays in view beside
 * the button on a laptop.
 */
export function ArtistPayoutsTable({
  payoutsState,
  artistNames,
  onMarkPaid,
}: ArtistPayoutsTableProps): React.ReactNode {
  const columns = useMemo<DataTableColumn<Payout>[]>(
    () => [
      {
        id: 'artist',
        header: 'Artist',
        accessorFn: (payout) => artistNames.get(payout.artistId) ?? payout.artistId,
        size: 150,
      },
      {
        id: 'period',
        header: 'Period',
        accessorFn: (payout) => payout.periodStart.getTime(),
        size: 215,
        cell: ({ row }) =>
          `${formatDate(row.original.periodStart)} - ${formatDate(row.original.periodEnd)}`,
      },
      dollars('amountOwed', 'Owed', 110),
      {
        accessorKey: 'status',
        header: 'Status',
        size: 110,
        cell: ({ row }) => (
          <Chip
            label={row.original.status === 'paid' ? 'Paid' : 'Pending'}
            color={row.original.status === 'paid' ? 'success' : 'warning'}
            size="small"
            variant="outlined"
          />
        ),
      },
      { accessorKey: 'saleCount', header: 'Sales', size: 90 },
      dollars('totalSales', 'Total sales', 130),
      dollars('totalCommission', 'Commission', 140),
      {
        id: 'actions',
        header: 'Actions',
        size: 130,
        enableSorting: false,
        cell: ({ row }) =>
          row.original.status === 'pending' ? (
            <Button size="small" variant="outlined" onClick={() => onMarkPaid(row.original)}>
              Mark Paid
            </Button>
          ) : null,
      },
    ],
    [artistNames, onMarkPaid]
  );

  if (payoutsState.status === 'error') {
    return <Alert severity="error">Failed to load payouts: {payoutsState.error}</Alert>;
  }

  return (
    <DataTable
      label="Artist payouts"
      rowsState={payoutsState}
      columns={columns}
      getRowId={(payout) => payout.id}
      initialSort={{ id: 'period', desc: true }}
      pinned={{ end: ['actions'] }}
      emptyMessage="No payouts here yet. Generate one for an artist's unpaid sales."
    />
  );
}

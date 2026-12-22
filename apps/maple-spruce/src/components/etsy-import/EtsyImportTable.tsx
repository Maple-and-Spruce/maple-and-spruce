'use client';

/**
 * Table of Etsy listings for review + bulk import selection.
 *
 * Shows each Etsy listing with its current sync status (imported or
 * available for import). All listings including multi-variant are
 * importable.
 */
import { useMemo } from 'react';
import { Alert, Box, Checkbox, Chip, Typography } from '@mui/material';
import type { RequestState } from '@maple/ts/domain';
import type { EtsyListingWithSyncInfo } from '@maple/ts/firebase/api-types';
import { DataTable, type DataTableColumn } from '@maple/react/ui/data-table';

export type EtsyListingId = EtsyListingWithSyncInfo['listing']['listing_id'];

export interface EtsyImportTableProps {
  listingsState: RequestState<EtsyListingWithSyncInfo[]>;
  /** Ids of the selected listings. */
  selection: EtsyListingId[];
  onSelectionChange: (selection: EtsyListingId[]) => void;
  /** Hide rows where imported===true. Default: true. */
  hideImported?: boolean;
}

function etsyDollars({ listing: { price } }: EtsyListingWithSyncInfo): number | undefined {
  return price?.divisor ? price.amount / price.divisor : undefined;
}

function formatEtsyPrice(row: EtsyListingWithSyncInfo): string {
  const dollars = etsyDollars(row);
  if (dollars === undefined) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: row.listing.price?.currency_code ?? 'USD',
  }).format(dollars);
}

function ListingImage({ listing }: Pick<EtsyListingWithSyncInfo, 'listing'>) {
  const src = listing.images?.[0]?.url_170x135;
  if (src) {
    return (
      <Box
        component="img"
        src={src}
        alt={listing.title}
        sx={{ display: 'block', width: 40, height: 40, objectFit: 'cover', borderRadius: 1 }}
      />
    );
  }
  return (
    <Box
      sx={{
        width: 40,
        height: 40,
        bgcolor: 'grey.200',
        borderRadius: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Typography variant="caption" color="textSecondary">
        —
      </Typography>
    </Box>
  );
}

export function EtsyImportTable({
  listingsState,
  selection,
  onSelectionChange,
  hideImported = true,
}: EtsyImportTableProps) {
  const rowsState = useMemo<RequestState<EtsyListingWithSyncInfo[]>>(
    () =>
      listingsState.status === 'success' && hideImported
        ? { status: 'success', data: listingsState.data.filter((r) => !r.imported) }
        : listingsState,
    [listingsState, hideImported]
  );

  const columns = useMemo<DataTableColumn<EtsyListingWithSyncInfo>[]>(() => {
    const selected = new Set(selection);
    // Every listing that can be imported, on every page: "select all" is how
    // a whole shop gets brought in.
    const importable =
      rowsState.status === 'success'
        ? rowsState.data.filter((r) => !r.imported).map((r) => r.listing.listing_id)
        : [];
    const tickedCount = importable.filter((id) => selected.has(id)).length;
    const allTicked = importable.length > 0 && tickedCount === importable.length;

    return [
      {
        id: 'select',
        header: 'Select',
        size: 60,
        enableSorting: false,
        meta: {
          headerContent: (
            <Checkbox
              size="small"
              sx={{ m: -1 }}
              checked={allTicked}
              indeterminate={tickedCount > 0 && !allTicked}
              disabled={importable.length === 0}
              onChange={() => onSelectionChange(allTicked ? [] : importable)}
              slotProps={{ input: { 'aria-label': 'Select all listings' } }}
            />
          ),
        },
        cell: ({ row: { original } }) => {
          const id = original.listing.listing_id;
          return (
            <Checkbox
              size="small"
              sx={{ m: -1 }}
              checked={selected.has(id)}
              disabled={original.imported}
              onChange={() =>
                onSelectionChange(
                  selected.has(id) ? selection.filter((other) => other !== id) : [...selection, id]
                )
              }
              slotProps={{ input: { 'aria-label': `Select ${original.listing.title}` } }}
            />
          );
        },
      },
      {
        id: 'image',
        header: 'Photo',
        size: 80,
        enableSorting: false,
        meta: { hideHeader: true },
        cell: ({ row }) => <ListingImage listing={row.original.listing} />,
      },
      {
        id: 'title',
        header: 'Title',
        accessorFn: (row) => row.listing.title,
        size: 300,
      },
      {
        id: 'price',
        header: 'Price',
        accessorFn: (row) => etsyDollars(row) ?? -1,
        size: 110,
        cell: ({ row }) => formatEtsyPrice(row.original),
      },
      {
        id: 'quantity',
        header: 'Qty',
        accessorFn: (row) => row.listing.quantity,
        size: 90,
      },
      {
        accessorKey: 'variantCount',
        header: 'Variants',
        size: 130,
        cell: ({ row: { original } }) =>
          original.variantCount <= 1 ? (
            <Chip size="small" label="Simple" variant="outlined" />
          ) : (
            <Chip size="small" label={`${original.variantCount} variants`} color="info" />
          ),
      },
      {
        id: 'status',
        header: 'Status',
        accessorFn: (row) => (row.imported ? 'Imported' : 'Available'),
        size: 130,
        cell: ({ row }) =>
          row.original.imported ? (
            <Chip size="small" label="Imported" color="success" />
          ) : (
            <Chip size="small" label="Available" variant="outlined" />
          ),
      },
    ];
  }, [rowsState, selection, onSelectionChange]);

  if (listingsState.status === 'error') {
    return <Alert severity="error">Failed to fetch Etsy listings: {listingsState.error}</Alert>;
  }

  return (
    <DataTable
      label="Etsy listings"
      rowsState={rowsState}
      columns={columns}
      getRowId={(row) => String(row.listing.listing_id)}
      initialSort={{ id: 'title', desc: false }}
      emptyMessage={
        listingsState.status === 'success' && listingsState.data.length > 0
          ? 'Every listing is already imported.'
          : 'No active listings on Etsy.'
      }
    />
  );
}

'use client';

import { useMemo } from 'react';
import { Alert, Box, Chip, Typography } from '@mui/material';
import type {
  Artist,
  Product,
  RequestState,
  Sale,
  SaleSource,
} from '@maple/ts/domain';
import { findVariant } from '@maple/ts/domain';
import { DataTable, type DataTableColumn } from '@maple/react/ui/data-table';

interface SalesDataTableProps {
  salesState: RequestState<Sale[]>;
  productMap: Map<string, Product>;
  artistMap: Map<string, Artist>;
}

const sourceColor: Record<SaleSource, 'primary' | 'secondary' | 'default'> = {
  square: 'primary',
  etsy: 'secondary',
  manual: 'default',
};

function formatCurrency(amount: number): string {
  return amount.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });
}

/** A dollar column, with digits that line up down the column. */
function dollars(
  key: 'salePrice' | 'commission' | 'artistEarnings',
  header: string,
  size: number
): DataTableColumn<Sale> {
  return {
    accessorKey: key,
    header,
    size,
    cell: ({ row }) => (
      <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
        {formatCurrency(row.original[key] ?? 0)}
      </Typography>
    ),
  };
}

export function SalesDataTable({
  salesState,
  productMap,
  artistMap,
}: SalesDataTableProps) {
  const columns = useMemo<DataTableColumn<Sale>[]>(
    () => [
      {
        id: 'soldAt',
        header: 'Date',
        accessorFn: (sale) => sale.soldAt?.getTime() ?? 0,
        size: 110,
        cell: ({ row }) => row.original.soldAt?.toLocaleDateString() ?? '',
      },
      {
        id: 'product',
        header: 'Product',
        accessorFn: (sale) =>
          productMap.get(sale.productId)?.squareCache?.name ?? sale.productId,
        size: 200,
      },
      {
        id: 'variant',
        header: 'Variant',
        accessorFn: (sale) => {
          if (!sale.variantId) return '—';
          const product = productMap.get(sale.productId);
          if (!product) return sale.variantId;
          return findVariant(product, sale.variantId)?.label ?? sale.variantId;
        },
        size: 110,
      },
      {
        id: 'artist',
        header: 'Artist',
        accessorFn: (sale) => artistMap.get(sale.artistId)?.name ?? 'Unknown',
        size: 140,
      },
      { accessorKey: 'quantitySold', header: 'Qty', size: 75 },
      dollars('salePrice', 'Sale price', 125),
      dollars('commission', 'Commission', 140),
      dollars('artistEarnings', 'Artist earnings', 130),
      {
        accessorKey: 'source',
        header: 'Source',
        size: 110,
        cell: ({ row }) => (
          <Chip
            label={row.original.source}
            size="small"
            color={sourceColor[row.original.source]}
            variant="outlined"
          />
        ),
      },
    ],
    [productMap, artistMap]
  );

  if (salesState.status === 'error') {
    return (
      <Alert severity="error">
        Failed to load sales: {salesState.error}
      </Alert>
    );
  }

  if (salesState.status === 'success' && salesState.data.length === 0) {
    return (
      <Box sx={{ textAlign: 'center', py: 8, color: 'text.secondary' }}>
        <Typography variant="h6">No sales yet</Typography>
        <Typography>
          Sales recorded on Square or Etsy show up here automatically. Use
          &quot;Record Sale&quot; for manual entries.
        </Typography>
      </Box>
    );
  }

  return (
    <DataTable
      label="Sales"
      rowsState={salesState}
      columns={columns}
      getRowId={(sale) => sale.id}
      initialSort={{ id: 'soldAt', desc: true }}
      emptyMessage="No sales yet"
    />
  );
}

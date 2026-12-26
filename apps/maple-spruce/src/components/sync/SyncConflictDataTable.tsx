'use client';

import { useMemo } from 'react';
import {
  Box,
  Chip,
  IconButton,
  Typography,
  Alert,
  Tooltip,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import WarningIcon from '@mui/icons-material/Warning';
import ErrorIcon from '@mui/icons-material/Error';
import SyncProblemIcon from '@mui/icons-material/SyncProblem';
import type {
  SyncConflict,
  SyncConflictType,
  SyncConflictStatus,
  RequestState,
} from '@maple/ts/domain';
import { formatPrice } from '@maple/ts/domain';
import { DataTable, type DataTableColumn } from '@maple/react/ui/data-table';

interface SyncConflictDataTableProps {
  conflictsState: RequestState<SyncConflict[]>;
  onResolve: (conflict: SyncConflict) => void;
  /** Optional filtered conflicts - if provided, uses these instead of conflictsState */
  filteredConflicts?: SyncConflict[];
}

const typeLabels: Record<SyncConflictType, string> = {
  quantity_mismatch: 'Quantity Mismatch',
  price_mismatch: 'Price Mismatch',
  missing_local: 'Missing Locally',
  missing_external: 'Missing Externally',
  unexpected_sale: 'Unexpected Sale',
};

const systemLabels: Record<string, string> = {
  square: 'Square',
  etsy: 'Etsy',
};

const typeColors: Record<SyncConflictType, 'error' | 'warning' | 'info'> = {
  quantity_mismatch: 'warning',
  price_mismatch: 'warning',
  missing_local: 'info',
  missing_external: 'error',
  unexpected_sale: 'error',
};

const statusColors: Record<SyncConflictStatus, 'warning' | 'success' | 'default'> = {
  pending: 'warning',
  resolved: 'success',
  ignored: 'default',
};

const statusIcons: Record<SyncConflictStatus, React.ReactNode> = {
  pending: <WarningIcon fontSize="small" />,
  resolved: <CheckCircleIcon fontSize="small" />,
  ignored: <ErrorIcon fontSize="small" />,
};

const detectedFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

function productName(conflict: SyncConflict): string {
  const name =
    conflict.localState.name || conflict.externalState.name || conflict.productId;
  return conflict.variantLabel ? `${name} (${conflict.variantLabel})` : name;
}

function systemName({ externalState: { system } }: SyncConflict): string {
  return systemLabels[system] ?? system;
}

export function SyncConflictDataTable({
  conflictsState,
  onResolve,
  filteredConflicts,
}: SyncConflictDataTableProps) {
  const rowsState = useMemo<RequestState<SyncConflict[]>>(
    () =>
      conflictsState.status === 'success' && filteredConflicts
        ? { status: 'success', data: filteredConflicts }
        : conflictsState,
    [conflictsState, filteredConflicts]
  );

  const columns = useMemo<DataTableColumn<SyncConflict>[]>(
    () => [
      {
        id: 'type',
        accessorFn: (conflict) => typeLabels[conflict.type],
        header: 'Type',
        size: 160,
        cell: ({ row: { original: conflict } }) => (
          <Chip
            label={typeLabels[conflict.type]}
            size="small"
            color={typeColors[conflict.type]}
            variant="outlined"
          />
        ),
      },
      {
        id: 'product',
        header: 'Product',
        size: 180,
        accessorFn: productName,
      },
      {
        id: 'localState',
        enableSorting: false,
        header: 'Local State',
        size: 150,
        cell: ({ row: { original: conflict } }) => {
          const state = conflict.localState;
          const type = conflict.type;

          if (type === 'missing_local') {
            return (
              <Typography variant="body2" color="textSecondary" sx={{
                fontStyle: 'italic'
              }}>Not tracked
                              </Typography>
            );
          }

          return (
            <Box>
              <Typography variant="body2">
                Qty: {state.quantity}
              </Typography>
              <Typography variant="body2" color="textSecondary">
                {formatPrice(state.price)}
              </Typography>
            </Box>
          );
        },
      },
      {
        id: 'system',
        header: 'System',
        size: 110,
        accessorFn: systemName,
        cell: ({ row: { original: conflict } }) => (
          <Chip
            label={systemName(conflict)}
            size="small"
            variant="outlined"
          />
        ),
      },
      {
        id: 'externalState',
        enableSorting: false,
        header: 'External State',
        size: 150,
        cell: ({ row: { original: conflict } }) => {
          const state = conflict.externalState;
          const type = conflict.type;

          if (type === 'missing_external') {
            return (
              <Typography variant="body2" color="textSecondary" sx={{
                fontStyle: 'italic'
              }}>Deleted
                              </Typography>
            );
          }

          return (
            <Box>
              <Typography variant="body2">
                Qty: {state.quantity}
              </Typography>
              <Typography variant="body2" color="textSecondary">
                {formatPrice(state.price)}
              </Typography>
            </Box>
          );
        },
      },
      {
        id: 'difference',
        enableSorting: false,
        header: 'Difference',
        size: 130,
        cell: ({ row: { original: conflict } }) => {
          const { localState, externalState, type } = conflict;

          if (type === 'quantity_mismatch') {
            const diff = localState.quantity - externalState.quantity;
            return (
              <Chip
                label={`${diff > 0 ? '+' : ''}${diff} qty`}
                size="small"
                color={diff > 0 ? 'success' : 'error'}
                variant="outlined"
              />
            );
          }

          if (type === 'price_mismatch') {
            const diff = localState.price - externalState.price;
            return (
              <Chip
                label={`${diff > 0 ? '+' : '-'}${formatPrice(Math.abs(diff))}`}
                size="small"
                color={diff > 0 ? 'success' : 'error'}
                variant="outlined"
              />
            );
          }

          return (
            <Typography variant="body2" color="textSecondary">
              —
            </Typography>
          );
        },
      },
      {
        id: 'detectedAt',
        accessorFn: (conflict) => conflict.detectedAt.getTime(),
        header: 'Detected',
        size: 150,
        cell: ({ row: { original: conflict } }) => (
          <Typography variant="body2">
            {detectedFormat.format(conflict.detectedAt)}
          </Typography>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        size: 120,
        cell: ({ row: { original: conflict } }) => (
          <Chip
            icon={statusIcons[conflict.status] as React.ReactElement}
            label={conflict.status}
            size="small"
            color={statusColors[conflict.status]}
            variant={conflict.status === 'pending' ? 'filled' : 'outlined'}
          />
        ),
      },
      {
        id: 'resolution',
        accessorFn: (conflict) => conflict.resolution ?? '',
        header: 'Resolution',
        size: 130,
        cell: ({ row: { original: conflict } }) => {
          if (!conflict.resolution) {
            return (
              <Typography variant="body2" color="textSecondary">
                —
              </Typography>
            );
          }

          const system = systemName(conflict);
          const resolutionLabels: Record<string, string> = {
            use_local: 'Used Local',
            use_external: `Used ${system}`,
            manual: 'Manual',
            ignored: 'Ignored',
          };

          return (
            <Tooltip title={conflict.notes || ''}>
              <Typography variant="body2">
                {resolutionLabels[conflict.resolution] || conflict.resolution}
              </Typography>
            </Tooltip>
          );
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        size: 100,
        enableSorting: false,
        cell: ({ row: { original: conflict } }) => {
          if (conflict.status !== 'pending') {
            return (
              <Typography variant="body2" color="textSecondary">
                —
              </Typography>
            );
          }

          return (
            <Tooltip title="Resolve conflict">
              <IconButton
                onClick={() => onResolve(conflict)}
                size="small"
                color="primary"
                aria-label="Resolve"
              >
                <SyncProblemIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          );
        },
      },
    ],
    [onResolve]
  );

  if (conflictsState.status === 'error') {
    return (
      <Alert severity="error">
        Failed to load sync conflicts: {conflictsState.error}
      </Alert>
    );
  }

  if (conflictsState.status === 'success' && conflictsState.data.length === 0) {
    return (
      <Box
        sx={{
          textAlign: 'center',
          py: 8,
          color: 'text.secondary',
        }}
      >
        <CheckCircleIcon sx={{ fontSize: 48, mb: 2, color: 'success.main' }} />
        <Typography variant="h6">No sync conflicts</Typography>
        <Typography>All inventory is in sync with external systems</Typography>
      </Box>
    );
  }

  return (
    <DataTable
      label="Sync conflicts"
      rowsState={rowsState}
      columns={columns}
      getRowId={(conflict) => conflict.id}
      initialSort={{ id: 'detectedAt', desc: true }}
      pinned={{ end: ['actions'] }}
      emptyMessage="No conflicts with this status"
    />
  );
}

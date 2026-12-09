'use client';

import { useMemo } from 'react';
import {
  Box,
  Chip,
  IconButton,
  Stack,
  Tooltip,
  Typography,
  Alert,
  Paper,
} from '@mui/material';
import { DataGrid, GridColDef, GridRenderCellParams } from '@mui/x-data-grid';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import StoreIcon from '@mui/icons-material/Store';
import PointOfSaleIcon from '@mui/icons-material/PointOfSale';
import CallSplitIcon from '@mui/icons-material/CallSplit';
import MiscellaneousServicesIcon from '@mui/icons-material/MiscellaneousServices';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import type { Product, Artist, Category, RequestState } from '@maple/ts/domain';
import {
  formatPrice,
  getSellableGaps,
  getTotalQuantity,
  isInSquare,
  isMultiVariant,
  identifyingImageUrl,
  isShopStock,
  needsRegisterCode,
} from '@maple/ts/domain';
import { surfaces, borders, radii, shadows } from '@maple/react/theme';
import { ProductNextStep, type PipelineActions } from './ProductNextStep';

interface ProductDataTableProps {
  productsState: RequestState<Product[]>;
  artistMap: Map<string, Artist>;
  categoryMap: Map<string, Category>;
  onEdit: (product: Product) => void;
  onDelete: (product: Product) => void;
  /** Put a draft in Square. Shown only on drafts that are not in Square yet (#380). */
  onMakeSellable?: (product: Product) => void;
  /** Products whose Make sellable call is in flight. */
  sellingIds?: ReadonlySet<string>;
  /** Split a draft into more specific products (#382). */
  onSplit?: (product: Product) => void;
  /**
   * Mark a product a service rung up at the register (a lesson), so it leaves
   * the shop, or put a service back as stock.
   */
  onToggleService?: (product: Product) => void;
  /** Products whose service/stock change is in flight. */
  kindChangingIds?: ReadonlySet<string>;
  /** Optional filtered products - if provided, uses these instead of productsState */
  filteredProducts?: Product[];
  /**
   * The pipeline view (#383): adds a Next step column with the stage's quick
   * actions, in place of the Etsy icon column.
   */
  pipeline?: PipelineActions;
  /** Shown when `filteredProducts` is empty but products exist (a stage tab with none). */
  emptyMessage?: string;
}

const statusColors: Record<string, 'success' | 'warning' | 'default'> = {
  active: 'success',
  draft: 'warning',
  discontinued: 'default',
};

export function ProductDataTable({
  productsState,
  artistMap,
  categoryMap,
  onEdit,
  onDelete,
  onMakeSellable,
  sellingIds,
  onSplit,
  onToggleService,
  kindChangingIds,
  filteredProducts,
  pipeline,
  emptyMessage,
}: ProductDataTableProps) {
  const columns: GridColDef[] = useMemo(
    () => [
      {
        field: 'image',
        headerName: '',
        width: 60,
        sortable: false,
        filterable: false,
        renderCell: (params: GridRenderCellParams<Product>) => {
          const imageUrl = identifyingImageUrl(params.row);
          return imageUrl ? (
            <Box
              component="img"
              src={imageUrl}
              alt={params.row.squareCache?.name || 'Product'}
              sx={{
                width: 40,
                height: 40,
                objectFit: 'cover',
                borderRadius: 1,
              }}
            />
          ) : (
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
        },
      },
      {
        field: 'name',
        headerName: 'Name',
        flex: 1,
        minWidth: 200,
        valueGetter: (_value, row: Product) => row.squareCache?.name || '',
        renderCell: (params: GridRenderCellParams<Product>) => {
          const variantCount = params.row.variants?.length ?? 0;
          const showBadge = isMultiVariant(params.row);
          return (
            <Stack
              direction="row"
              spacing={1}
              sx={{
                alignItems: 'center',
              }}
            >
              <Typography
                variant="body2"
                sx={{
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {(params.value as string) || ''}
              </Typography>
              {showBadge && (
                <Tooltip title={`${variantCount} variants`}>
                  <Chip
                    label={`${variantCount} variants`}
                    size="small"
                    color="primary"
                    variant="outlined"
                  />
                </Tooltip>
              )}
            </Stack>
          );
        },
      },
      {
        field: 'category',
        headerName: 'Category',
        width: 150,
        valueGetter: (_value, row: Product) => {
          if (!row.categoryId) return 'Uncategorized';
          return categoryMap.get(row.categoryId)?.name || 'Unknown';
        },
        renderCell: (params: GridRenderCellParams) => (
          <Chip
            label={params.value as string}
            size="small"
            variant={params.value === 'Uncategorized' ? 'outlined' : 'filled'}
            color={params.value === 'Uncategorized' ? 'default' : 'primary'}
          />
        ),
      },
      {
        field: 'artist',
        headerName: 'Artist',
        width: 150,
        valueGetter: (_value, row: Product) => {
          return artistMap.get(row.artistId)?.name || 'Unknown';
        },
      },
      {
        field: 'price',
        headerName: 'Price',
        width: 110,
        valueGetter: (_value, row: Product) =>
          row.variants?.[0]?.priceCents ?? row.squareCache?.priceCents ?? 0,
        renderCell: (params: GridRenderCellParams<Product>) => {
          const variants = params.row.variants ?? [];
          if (variants.length > 1) {
            const prices = variants.map((v) => v.priceCents);
            const min = Math.min(...prices);
            const max = Math.max(...prices);
            return (
              <Typography
                variant="body2"
                sx={{
                  fontWeight: 'medium',
                }}
              >
                {min === max
                  ? formatPrice(min)
                  : `${formatPrice(min)} – ${formatPrice(max)}`}
              </Typography>
            );
          }
          return (
            <Typography
              variant="body2"
              sx={{
                fontWeight: 'medium',
              }}
            >
              {formatPrice(params.value as number)}
            </Typography>
          );
        },
      },
      {
        field: 'quantity',
        headerName: 'Qty',
        width: 80,
        // Sum across all variants — surfaces total stock across sizes/colors.
        valueGetter: (_value, row: Product) =>
          row.variants?.length
            ? getTotalQuantity(row)
            : row.squareCache?.quantity || 0,
        renderCell: (params: GridRenderCellParams<Product>) => {
          const qty = params.value as number;
          const chip = (
            <Chip
              label={params.row.countVerified === false ? `~${qty}` : qty}
              size="small"
              color={qty === 0 ? 'error' : qty <= 5 ? 'warning' : 'default'}
              variant="outlined"
            />
          );
          return params.row.countVerified === false ? (
            <Tooltip title="Estimated: count by hand">{chip}</Tooltip>
          ) : (
            chip
          );
        },
      },
      ...(pipeline
        ? [
            {
              field: 'next',
              headerName: 'Next step',
              flex: 1.4,
              minWidth: 320,
              sortable: false,
              filterable: false,
              renderCell: (params: GridRenderCellParams<Product>) => (
                <ProductNextStep
                  product={params.row}
                  actions={pipeline}
                  artist={artistMap.get(params.row.artistId)}
                />
              ),
            } satisfies GridColDef,
          ]
        : [
            {
              field: 'etsy',
              headerName: 'Etsy',
              width: 80,
              sortable: false,
              valueGetter: (_value: unknown, row: Product) =>
                row.etsyListingId ? 1 : 0,
              renderCell: (params: GridRenderCellParams<Product>) => (
                <Tooltip
                  title={
                    params.row.etsyListingId
                      ? 'Listed on Etsy'
                      : 'Not pushed to Etsy yet'
                  }
                >
                  <StoreIcon
                    fontSize="small"
                    color={params.row.etsyListingId ? 'success' : 'disabled'}
                  />
                </Tooltip>
              ),
            },
          ]),
      {
        field: 'status',
        headerName: 'Status',
        width: 120,
        renderCell: (params: GridRenderCellParams<Product>) => {
          if (!isShopStock(params.row)) {
            return (
              <Tooltip title="Rung up at the register, not shop stock">
                <Chip label="service" size="small" variant="outlined" />
              </Tooltip>
            );
          }
          const chip = (
            <Chip
              label={params.row.status}
              size="small"
              color={statusColors[params.row.status] || 'default'}
            />
          );
          return params.row.status === 'draft' && !isInSquare(params.row) ? (
            <Tooltip title="Not in Square yet, so it cannot be sold">
              {chip}
            </Tooltip>
          ) : (
            chip
          );
        },
      },
      {
        field: 'sku',
        headerName: 'Code',
        width: 130,
        // The register code(s), #381. An opaque `prd_…` SKU means "no code
        // yet", so it shows as a dash rather than as noise.
        valueGetter: (_value, row: Product) => {
          const skus = (row.variants ?? []).map((v) => v.sku);
          if (skus.length === 0 && row.squareCache?.sku)
            skus.push(row.squareCache.sku);
          const shown = skus.filter((sku) => !needsRegisterCode(sku));
          return shown.length > 0 ? shown.join(', ') : '—';
        },
      },
      {
        field: 'actions',
        headerName: '',
        width: 190,
        sortable: false,
        filterable: false,
        renderCell: (params: GridRenderCellParams<Product>) => (
          <Box sx={{ display: 'flex', gap: 0.5 }}>
            {onMakeSellable &&
              isShopStock(params.row) &&
              params.row.status === 'draft' &&
              !isInSquare(params.row) &&
              (() => {
                const gaps = getSellableGaps(params.row, artistMap.get(params.row.artistId));
                const busy = sellingIds?.has(params.row.id) ?? false;
                return (
                  <Tooltip
                    title={
                      gaps.length > 0
                        ? `Needs: ${gaps.map((g) => g.label.toLowerCase()).join(', ')}`
                        : 'Make sellable: put it in Square'
                    }
                  >
                    <span>
                      <IconButton
                        onClick={() => onMakeSellable(params.row)}
                        size="small"
                        aria-label="Make sellable"
                        color="primary"
                        disabled={gaps.length > 0 || busy}
                      >
                        <PointOfSaleIcon fontSize="small" />
                      </IconButton>
                    </span>
                  </Tooltip>
                );
              })()}
            {onSplit &&
              params.row.status === 'draft' &&
              !isInSquare(params.row) &&
              params.row.variants.length === 1 &&
              params.row.variants[0].quantity > 1 && (
                <Tooltip title="Split into more specific products">
                  <IconButton
                    onClick={() => onSplit(params.row)}
                    size="small"
                    aria-label="Split"
                  >
                    <CallSplitIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
            {onToggleService &&
              (() => {
                const service = !isShopStock(params.row);
                const label = service
                  ? 'Back to shop stock'
                  : 'Not shop stock: a service';
                return (
                  <Tooltip
                    title={
                      service
                        ? 'Back to shop stock'
                        : 'Not shop stock: a service rung up at the register, such as a lesson'
                    }
                  >
                    <span>
                      <IconButton
                        onClick={() => onToggleService(params.row)}
                        size="small"
                        aria-label={label}
                        disabled={kindChangingIds?.has(params.row.id) ?? false}
                      >
                        {service ? (
                          <Inventory2Icon fontSize="small" />
                        ) : (
                          <MiscellaneousServicesIcon fontSize="small" />
                        )}
                      </IconButton>
                    </span>
                  </Tooltip>
                );
              })()}
            <IconButton
              onClick={() => onEdit(params.row)}
              size="small"
              aria-label="Edit"
            >
              <EditIcon fontSize="small" />
            </IconButton>
            <IconButton
              onClick={() => onDelete(params.row)}
              size="small"
              aria-label="Delete"
              color="error"
            >
              <DeleteIcon fontSize="small" />
            </IconButton>
          </Box>
        ),
      },
    ],
    [
      artistMap,
      categoryMap,
      onEdit,
      onDelete,
      onMakeSellable,
      sellingIds,
      onSplit,
      pipeline,
      onToggleService,
      kindChangingIds,
    ],
  );

  if (productsState.status === 'error') {
    return (
      <Alert severity="error">
        Failed to load products: {productsState.error}
      </Alert>
    );
  }

  // Use filtered products if provided, otherwise use all products from state
  const products =
    filteredProducts ??
    (productsState.status === 'success' ? productsState.data : []);

  if (productsState.status === 'success' && productsState.data.length === 0) {
    return (
      <Box
        sx={{
          textAlign: 'center',
          py: 8,
          color: 'text.secondary',
        }}
      >
        <Typography variant="h6">No products yet</Typography>
        <Typography>Click &quot;Add Product&quot; to get started</Typography>
      </Box>
    );
  }

  if (
    productsState.status === 'success' &&
    filteredProducts !== undefined &&
    filteredProducts.length === 0 &&
    emptyMessage
  ) {
    return (
      <Box sx={{ textAlign: 'center', py: 6, color: 'text.secondary' }}>
        <Typography>{emptyMessage}</Typography>
      </Box>
    );
  }

  return (
    <Paper
      elevation={0}
      sx={{
        width: '100%',
        backgroundColor: surfaces.paper,
        borderRadius: `${radii.lg}px`,
        border: `1px solid ${borders.default}`,
        boxShadow: shadows.sm,
        overflow: 'hidden',
      }}
    >
      <DataGrid
        rows={products}
        columns={columns}
        // Idle is "not fetched yet", not empty: draw it as loading.
        loading={
          productsState.status === 'loading' || productsState.status === 'idle'
        }
        pageSizeOptions={[10, 25, 50]}
        initialState={{
          pagination: { paginationModel: { pageSize: 25 } },
          sorting: { sortModel: [{ field: 'name', sort: 'asc' }] },
        }}
        disableRowSelectionOnClick
        autoHeight
        sx={{
          border: 'none',
          backgroundColor: surfaces.paper,
          // MUI X 9 sets its theme variables from a later <style> rule with the
          // same specificity as sx, so a plain sx variable loses. `&.MuiDataGrid-root`
          // doubles the class and wins.
          '&.MuiDataGrid-root': {
            '--DataGrid-t-header-background-base': surfaces.tableHeader,
          },
          '& .MuiDataGrid-columnHeaders': {
            backgroundColor: surfaces.tableHeader,
            borderBottom: `1px solid ${borders.subtle}`,
          },
          '& .MuiDataGrid-columnHeaderTitle': {
            fontWeight: 600,
          },
          '& .MuiDataGrid-cell': {
            display: 'flex',
            alignItems: 'center',
            borderColor: borders.subtle,
          },
          '& .MuiDataGrid-row:last-child .MuiDataGrid-cell': {
            borderBottom: 'none',
          },
          '& .MuiDataGrid-footerContainer': {
            borderTop: `1px solid ${borders.subtle}`,
          },
        }}
      />
    </Paper>
  );
}

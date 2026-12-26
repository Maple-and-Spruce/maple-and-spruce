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
} from '@mui/material';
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
import { DataTable, type DataTableColumn } from '@maple/react/ui/data-table';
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
  emptyMessage = 'No products match',
}: ProductDataTableProps) {
  const rowsState = useMemo<RequestState<Product[]>>(
    () =>
      productsState.status === 'success' && filteredProducts
        ? { status: 'success', data: filteredProducts }
        : productsState,
    [productsState, filteredProducts]
  );

  const columns = useMemo<DataTableColumn<Product>[]>(
    () => [
      {
        id: 'image',
        header: 'Photo',
        meta: { hideHeader: true },
        size: 76,
        enableSorting: false,
        cell: ({ row: { original: product } }) => {
          const imageUrl = identifyingImageUrl(product);
          return imageUrl ? (
            <Box
              component="img"
              src={imageUrl}
              alt={product.squareCache?.name || 'Product'}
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
        id: 'name',
        header: 'Name',
        size: 200,
        accessorFn: (row) => row.squareCache?.name || '',
        cell: ({ row: { original: product }, getValue }) => {
          const variantCount = product.variants?.length ?? 0;
          const showBadge = isMultiVariant(product);
          return (
            <Stack
              direction="row"
              spacing={1}
              sx={{
                alignItems: 'center',
              }}
            >
              <Typography variant="body2">
                {getValue<string>()}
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
        id: 'category',
        header: 'Category',
        size: 150,
        accessorFn: (row) => {
          if (!row.categoryId) return 'Uncategorized';
          return categoryMap.get(row.categoryId)?.name || 'Unknown';
        },
        cell: ({ getValue }) => (
          <Chip
            label={getValue<string>()}
            size="small"
            variant={getValue() === 'Uncategorized' ? 'outlined' : 'filled'}
            color={getValue() === 'Uncategorized' ? 'default' : 'primary'}
          />
        ),
      },
      {
        id: 'artist',
        header: 'Artist',
        size: 150,
        accessorFn: (row) => artistMap.get(row.artistId)?.name || 'Unknown',
      },
      {
        id: 'price',
        header: 'Price',
        size: 120,
        accessorFn: (row) =>
          row.variants?.[0]?.priceCents ?? row.squareCache?.priceCents ?? 0,
        cell: ({ row: { original: product }, getValue }) => {
          const variants = product.variants ?? [];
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
              {formatPrice(getValue<number>())}
            </Typography>
          );
        },
      },
      {
        id: 'quantity',
        header: 'Qty',
        size: 90,
        // Sum across all variants — surfaces total stock across sizes/colors.
        accessorFn: (row) =>
          row.variants?.length
            ? getTotalQuantity(row)
            : row.squareCache?.quantity || 0,
        cell: ({ row: { original: product }, getValue }) => {
          const qty = getValue<number>();
          const chip = (
            <Chip
              label={product.countVerified === false ? `~${qty}` : qty}
              size="small"
              color={qty === 0 ? 'error' : qty <= 5 ? 'warning' : 'default'}
              variant="outlined"
            />
          );
          return product.countVerified === false ? (
            <Tooltip title="Estimated: count by hand">{chip}</Tooltip>
          ) : (
            chip
          );
        },
      },
      ...((pipeline
        ? [
            {
              id: 'next',
              header: 'Next step',
              size: 320,
              enableSorting: false,
              cell: ({ row: { original: product } }) => (
                <ProductNextStep
                  product={product}
                  actions={pipeline}
                  artist={artistMap.get(product.artistId)}
                />
              ),
            },
          ]
        : [
            {
              id: 'etsy',
              header: 'Etsy',
              size: 80,
              enableSorting: false,
              accessorFn: (row: Product) =>
                row.etsyListingId ? 1 : 0,
              cell: ({ row: { original: product } }) => (
                <Tooltip
                  title={
                    product.etsyListingId
                      ? 'Listed on Etsy'
                      : 'Not pushed to Etsy yet'
                  }
                >
                  <StoreIcon
                    fontSize="small"
                    color={product.etsyListingId ? 'success' : 'disabled'}
                  />
                </Tooltip>
              ),
            },
          ]) as DataTableColumn<Product>[]),
      {
        id: 'status',
        // As it is shown: a service is not a stock status.
        accessorFn: (row) => (isShopStock(row) ? row.status : 'service'),
        header: 'Status',
        size: 120,
        cell: ({ row: { original: product } }) => {
          if (!isShopStock(product)) {
            return (
              <Tooltip title="Rung up at the register, not shop stock">
                <Chip label="service" size="small" variant="outlined" />
              </Tooltip>
            );
          }
          const chip = (
            <Chip
              label={product.status}
              size="small"
              color={statusColors[product.status] || 'default'}
            />
          );
          return product.status === 'draft' && !isInSquare(product) ? (
            <Tooltip title="Not in Square yet, so it cannot be sold">
              {chip}
            </Tooltip>
          ) : (
            chip
          );
        },
      },
      {
        id: 'sku',
        header: 'Code',
        size: 130,
        // The register code(s), #381. An opaque `prd_…` SKU means "no code
        // yet", so it shows as a dash rather than as noise.
        accessorFn: (row) => {
          const skus = (row.variants ?? []).map((v) => v.sku);
          if (skus.length === 0 && row.squareCache?.sku)
            skus.push(row.squareCache.sku);
          const shown = skus.filter((sku) => !needsRegisterCode(sku));
          return shown.length > 0 ? shown.join(', ') : '—';
        },
      },
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'right', hideHeader: true },
        size: 220,
        enableSorting: false,
        cell: ({ row: { original: product } }) => (
          <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'flex-end' }}>
            {onMakeSellable &&
              isShopStock(product) &&
              product.status === 'draft' &&
              !isInSquare(product) &&
              (() => {
                const gaps = getSellableGaps(product, artistMap.get(product.artistId));
                const busy = sellingIds?.has(product.id) ?? false;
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
                        onClick={() => onMakeSellable(product)}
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
              product.status === 'draft' &&
              !isInSquare(product) &&
              product.variants.length === 1 &&
              product.variants[0].quantity > 1 && (
                <Tooltip title="Split into more specific products">
                  <IconButton
                    onClick={() => onSplit(product)}
                    size="small"
                    aria-label="Split"
                  >
                    <CallSplitIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
            {onToggleService &&
              (() => {
                const service = !isShopStock(product);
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
                        onClick={() => onToggleService(product)}
                        size="small"
                        aria-label={label}
                        disabled={kindChangingIds?.has(product.id) ?? false}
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
              onClick={() => onEdit(product)}
              size="small"
              aria-label="Edit"
            >
              <EditIcon fontSize="small" />
            </IconButton>
            <IconButton
              onClick={() => onDelete(product)}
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

  return (
    <DataTable
      label="Products"
      rowsState={rowsState}
      columns={columns}
      getRowId={(product) => product.id}
      initialSort={{ id: 'name', desc: false }}
      pinned={{ end: ['actions'] }}
      emptyMessage={emptyMessage}
    />
  );
}

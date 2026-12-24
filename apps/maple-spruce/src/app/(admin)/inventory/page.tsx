'use client';

import { useState, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { Box, Typography, Button, Snackbar, Alert } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import LabelIcon from '@mui/icons-material/LocalOffer';
import ChecklistIcon from '@mui/icons-material/Checklist';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import PointOfSaleIcon from '@mui/icons-material/PointOfSale';
import PhotoLibraryIcon from '@mui/icons-material/PhotoLibrary';
import type {
  Product,
  CreateProductInput,
  Artist,
  Category,
  EtsyIntent,
  ProductStage,
  RequestState,
} from '@maple/ts/domain';
import {
  countByStage,
  errorMessageFor,
  getProductStage,
  isShopStock,
} from '@maple/ts/domain';
import { DeleteConfirmDialog } from '@maple/react/ui';
import {
  AssignCodesDialog,
  BulkSellDialog,
  PipelineStageTabs,
  SplitProductDialog,
  ProductDataTable,
  ProductFilterToolbar,
  ProductForm,
  defaultFilters,
} from '../../../components/inventory';
import type {
  PipelineActions,
  ProductFilters,
  StageTab,
} from '../../../components/inventory';
import {
  useProducts,
  useArtists,
  useCategories,
  useEtsyPush,
  useEtsyTemplateIndex,
} from '../../../hooks';

export default function InventoryPage() {
  // Product state from hook (fetches on mount)
  const {
    productsState,
    createProduct,
    updateProduct,
    makeProductSellable,
    assignRegisterCodes,
    makeProductsSellable,
    splitProduct,
    fetchProducts,
    deleteProduct: deleteProductApi,
  } = useProducts();

  // Artist state for dropdown and display
  const { artistsState } = useArtists();

  // Category state for dropdown and display
  const { categoriesState } = useCategories();

  // Filter state
  const [filters, setFilters] = useState<ProductFilters>(defaultFilters);

  // Create artist lookup map for efficient name display
  const artistMap = useMemo(() => {
    if (artistsState.status !== 'success') return new Map<string, Artist>();
    return new Map(artistsState.data.map((a) => [a.id, a]));
  }, [artistsState]);

  // Create category lookup map for efficient name display
  const categoryMap = useMemo(() => {
    if (categoriesState.status !== 'success')
      return new Map<string, Category>();
    return new Map(categoriesState.data.map((c) => [c.id, c]));
  }, [categoriesState]);

  // Apply filters to products
  const filteredProducts = useMemo(() => {
    if (productsState.status !== 'success') return [];

    let result = productsState.data;

    // Services rung up at the register (lessons) are not shop stock.
    if (!filters.showServices) {
      result = result.filter(isShopStock);
    }

    // Search filter
    if (filters.search.trim()) {
      const searchLower = filters.search.toLowerCase();
      result = result.filter((p) => {
        const name = p.squareCache?.name?.toLowerCase() || '';
        // Every variant's SKU, so a register code finds its product.
        const skus = [
          p.squareCache?.sku,
          ...(p.variants ?? []).map((v) => v.sku),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        const description = p.squareCache?.description?.toLowerCase() || '';
        return (
          name.includes(searchLower) ||
          skus.includes(searchLower) ||
          description.includes(searchLower)
        );
      });
    }

    // Category filter
    if (filters.categoryIds.length > 0) {
      result = result.filter((p) => {
        // Handle uncategorized filter (empty string in categoryIds)
        if (filters.categoryIds.includes('')) {
          return !p.categoryId || filters.categoryIds.includes(p.categoryId);
        }
        return p.categoryId && filters.categoryIds.includes(p.categoryId);
      });
    }

    // Artist filter
    if (filters.artistIds.length > 0) {
      result = result.filter((p) => filters.artistIds.includes(p.artistId));
    }

    // Status filter
    if (filters.statuses.length > 0) {
      result = result.filter((p) => filters.statuses.includes(p.status));
    }

    // In stock only
    if (filters.inStockOnly) {
      result = result.filter((p) => (p.squareCache?.quantity || 0) > 0);
    }

    return result;
  }, [productsState, filters]);

  // Pipeline stages (#383): counts follow the filters above, the tab picks a stage.
  const [stage, setStage] = useState<StageTab>('all');
  const stageCountsState: RequestState<Record<ProductStage, number>> = useMemo(
    () =>
      productsState.status === 'success'
        ? { status: 'success', data: countByStage(filteredProducts) }
        : productsState.status === 'error'
          ? { status: 'error', error: productsState.error }
          : { status: 'loading' },
    [productsState, filteredProducts],
  );
  const stageProducts = useMemo(
    () =>
      stage === 'all'
        ? filteredProducts
        : filteredProducts.filter((p) => getProductStage(p) === stage),
    [filteredProducts, stage],
  );

  // Form dialog state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Register codes (#381)
  const [isAssignOpen, setIsAssignOpen] = useState(false);

  // Bulk sell and split (#382)
  const [isBulkSellOpen, setIsBulkSellOpen] = useState(false);
  const [productToSplit, setProductToSplit] = useState<Product | null>(null);

  // Delete dialog state
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleOpenForm = useCallback((product?: Product) => {
    setEditingProduct(product);
    setIsFormOpen(true);
  }, []);

  const handleCloseForm = useCallback(() => {
    setIsFormOpen(false);
    setEditingProduct(undefined);
  }, []);

  const handleSubmitForm = useCallback(
    async (data: CreateProductInput): Promise<Product | void> => {
      setIsSubmitting(true);

      try {
        if (editingProduct) {
          return await updateProduct({ id: editingProduct.id, ...data });
        } else {
          return await createProduct(data);
        }
        // Form handles closing on success
      } finally {
        setIsSubmitting(false);
      }
    },
    [editingProduct, createProduct, updateProduct],
  );

  // Make sellable (#380): puts a draft in Square
  const [sellingIds, setSellingIds] = useState<ReadonlySet<string>>(new Set());
  const [sellNotice, setSellNotice] = useState<{
    severity: 'success' | 'error';
    message: string;
  } | null>(null);

  const handleMakeSellable = useCallback(
    async (product: Product) => {
      setSellingIds((prev) => new Set(prev).add(product.id));
      try {
        await makeProductSellable(product.id);
        setSellNotice({
          severity: 'success',
          message: `${product.squareCache.name} is in Square and ready to sell.`,
        });
      } catch (error) {
        setSellNotice({
          severity: 'error',
          message: errorMessageFor(error, 'Could not make it sellable'),
        });
      } finally {
        setSellingIds((prev) => {
          const next = new Set(prev);
          next.delete(product.id);
          return next;
        });
      }
    },
    [makeProductSellable],
  );

  // Pipeline quick actions (#383)
  const { templatesState } = useEtsyTemplateIndex();
  const { pushToEtsy } = useEtsyPush();
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());

  const withBusy = useCallback(
    async (
      product: Product,
      action: () => Promise<string>,
      failure: string,
    ) => {
      setBusyIds((prev) => new Set(prev).add(product.id));
      try {
        const message = await action();
        setSellNotice({ severity: 'success', message });
      } catch (error) {
        setSellNotice({
          severity: 'error',
          message: errorMessageFor(error, failure),
        });
      } finally {
        setBusyIds((prev) => {
          const next = new Set(prev);
          next.delete(product.id);
          return next;
        });
      }
    },
    [],
  );

  const pipeline: PipelineActions = useMemo(
    () => ({
      etsyTemplatesState: templatesState,
      busyIds,
      onSetEtsyIntent: (product: Product, etsyIntent: EtsyIntent) =>
        withBusy(
          product,
          async () => {
            await updateProduct({ id: product.id, etsyIntent });
            const name = product.squareCache.name;
            return etsyIntent === 'yes'
              ? `${name} is an Etsy candidate.`
              : etsyIntent === 'no'
                ? `${name} will stay in the store only.`
                : `${name} is back in store, undecided for Etsy.`;
          },
          'Could not save the Etsy decision',
        ),
      onMarkCounted: (product: Product) =>
        withBusy(
          product,
          async () => {
            await updateProduct({ id: product.id, countVerified: true });
            return `${product.squareCache.name}: count marked as checked.`;
          },
          'Could not mark the count',
        ),
      onPushToEtsy: (product: Product) =>
        withBusy(
          product,
          async () => {
            const result = await pushToEtsy(product.id);
            if (!result.success)
              throw new Error(result.error ?? 'Etsy refused the listing');
            await fetchProducts();
            return `${product.squareCache.name} is a draft listing on Etsy. Review and activate it there.`;
          },
          'Could not push to Etsy',
        ),
    }),
    [
      templatesState,
      busyIds,
      withBusy,
      updateProduct,
      pushToEtsy,
      fetchProducts,
    ],
  );

  // Service or stock: a lesson rung up at the register is not shop inventory
  const [kindChangingIds, setKindChangingIds] = useState<ReadonlySet<string>>(
    new Set(),
  );

  const handleToggleService = useCallback(
    async (product: Product) => {
      const toService = isShopStock(product);
      setKindChangingIds((prev) => new Set(prev).add(product.id));
      try {
        await updateProduct({
          id: product.id,
          kind: toService ? 'service' : 'stock',
        });
        setSellNotice({
          severity: 'success',
          message: toService
            ? `${product.squareCache.name} is a service now, so it is hidden from the shop inventory.`
            : `${product.squareCache.name} is shop stock again.`,
        });
      } catch (error) {
        setSellNotice({
          severity: 'error',
          message: errorMessageFor(error, 'Could not change it'),
        });
      } finally {
        setKindChangingIds((prev) => {
          const next = new Set(prev);
          next.delete(product.id);
          return next;
        });
      }
    },
    [updateProduct],
  );

  const handleOpenDelete = useCallback((product: Product) => {
    setProductToDelete(product);
  }, []);

  const handleCloseDelete = useCallback(() => {
    setProductToDelete(null);
  }, []);

  const handleConfirmDelete = useCallback(async () => {
    if (!productToDelete) return;

    setIsDeleting(true);

    try {
      await deleteProductApi(productToDelete.id);
      handleCloseDelete();
    } catch (error) {
      console.error('Failed to delete product:', error);
      // TODO: Show error toast
    } finally {
      setIsDeleting(false);
    }
  }, [productToDelete, handleCloseDelete, deleteProductApi]);

  const totalCount =
    productsState.status === 'success' ? productsState.data.length : 0;
  const serviceCount =
    productsState.status === 'success'
      ? productsState.data.filter((p) => !isShopStock(p)).length
      : 0;

  return (
    <>
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          mb: 3,
        }}
      >
        <Typography variant="h4" component="h1">
          Inventory
        </Typography>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <Button
            startIcon={<LabelIcon />}
            onClick={() => setIsAssignOpen(true)}
            disabled={productsState.status !== 'success'}
          >
            Assign register codes
          </Button>
          <Button
            component={Link}
            href="/inventory/import"
            startIcon={<UploadFileIcon />}
          >
            Import CSV
          </Button>
          <Button
            startIcon={<PointOfSaleIcon />}
            onClick={() => setIsBulkSellOpen(true)}
            disabled={productsState.status !== 'success'}
          >
            Make ready drafts sellable
          </Button>
          <Button
            component={Link}
            href="/inventory/codes"
            startIcon={<ChecklistIcon />}
          >
            Code checklist
          </Button>
          <Button
            component={Link}
            href="/inventory/photos"
            startIcon={<PhotoLibraryIcon />}
          >
            Walkthrough photos
          </Button>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={() => handleOpenForm()}
          >
            Add Product
          </Button>
        </Box>
      </Box>

      <ProductFilterToolbar
        filters={filters}
        onFiltersChange={setFilters}
        artists={artistsState.status === 'success' ? artistsState.data : []}
        categories={
          categoriesState.status === 'success' ? categoriesState.data : []
        }
        totalCount={totalCount}
        filteredCount={filteredProducts.length}
        serviceCount={serviceCount}
      />

      <PipelineStageTabs
        value={stage}
        onChange={setStage}
        countsState={stageCountsState}
        total={
          productsState.status === 'success'
            ? filteredProducts.length
            : undefined
        }
      />

      <ProductDataTable
        productsState={productsState}
        artistMap={artistMap}
        categoryMap={categoryMap}
        onEdit={handleOpenForm}
        onDelete={handleOpenDelete}
        onMakeSellable={handleMakeSellable}
        sellingIds={sellingIds}
        onSplit={setProductToSplit}
        filteredProducts={stageProducts}
        pipeline={pipeline}
        emptyMessage={
          stage === 'all'
            ? 'No products match the filters.'
            : `No products in ${stage === 'etsyNo' ? 'Etsy: no' : 'this stage'}.`
        }
        onToggleService={handleToggleService}
        kindChangingIds={kindChangingIds}
      />

      {sellNotice && (
        <Snackbar
          open
          autoHideDuration={6000}
          onClose={() => setSellNotice(null)}
        >
          <Alert
            severity={sellNotice.severity}
            onClose={() => setSellNotice(null)}
            variant="filled"
          >
            {sellNotice.message}
          </Alert>
        </Snackbar>
      )}

      <ProductForm
        open={isFormOpen}
        onClose={handleCloseForm}
        onSubmit={handleSubmitForm}
        product={editingProduct}
        artists={artistsState.status === 'success' ? artistsState.data : []}
        categories={
          categoriesState.status === 'success' ? categoriesState.data : []
        }
        isSubmitting={isSubmitting}
      />

      <AssignCodesDialog
        open={isAssignOpen}
        onClose={() => setIsAssignOpen(false)}
        onAssign={assignRegisterCodes}
      />

      <BulkSellDialog
        open={isBulkSellOpen}
        onClose={() => setIsBulkSellOpen(false)}
        onSell={makeProductsSellable}
      />

      <SplitProductDialog
        product={productToSplit}
        onClose={() => setProductToSplit(null)}
        onSplit={splitProduct}
      />

      <DeleteConfirmDialog
        open={!!productToDelete}
        onClose={handleCloseDelete}
        onConfirm={handleConfirmDelete}
        isDeleting={isDeleting}
        title="Delete Product?"
        itemName={productToDelete?.squareCache.name ?? ''}
      />
    </>
  );
}

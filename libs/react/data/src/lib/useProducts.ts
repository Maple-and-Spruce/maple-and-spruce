'use client';

import { useState, useCallback, useEffect } from 'react';
import { httpsCallableFromURL } from 'firebase/functions';
import {
  getMapleFunctions,
  routerCallableUrl,
} from '@maple/ts/firebase/firebase-config';
import { callDeduped } from './call-deduped';
import type {
  Product,
  CreateProductInput,
  UpdateProductInput,
  RequestState,
} from '@maple/ts/domain';
import type {
  GetProductsRequest,
  GetProductsResponse,
  CreateProductRequest,
  CreateProductResponse,
  UpdateProductRequest,
  UpdateProductResponse,
  MakeProductSellableRequest,
  MakeProductSellableResponse,
  AssignRegisterCodesRequest,
  AssignRegisterCodesResponse,
  DeleteProductRequest,
  DeleteProductResponse,
  ImportProductsRequest,
  ImportProductsResponse,
  MakeProductsSellableRequest,
  MakeProductsSellableResponse,
  SplitProductRequest,
  SplitProductResponse,
} from '@maple/ts/firebase/api-types';
import type { ImportProductInput, SplitPart } from '@maple/ts/domain';
import { errorMessageFor } from '@maple/ts/domain';

/**
 * Hook for managing product CRUD operations
 *
 * Provides state management and API calls for the inventory system.
 */
export function useProducts() {
  const [productsState, setProductsState] = useState<RequestState<Product[]>>({
    status: 'idle',
  });

  const fetchProducts = useCallback(async () => {
    setProductsState({ status: 'loading' });

    try {
      const result = await callDeduped<GetProductsRequest, GetProductsResponse>(
        { router: 'products', route: 'getProducts' },
        {},
      );
      setProductsState({
        status: 'success',
        data: result.data.products,
      });
    } catch (error) {
      console.error('Failed to fetch products:', error);
      setProductsState({
        status: 'error',
        error: errorMessageFor(error, 'Failed to fetch products'),
      });
    }
  }, []);

  const createProduct = useCallback(
    async (input: CreateProductInput): Promise<Product> => {
      const functions = getMapleFunctions();
      const create = httpsCallableFromURL<
        CreateProductRequest,
        CreateProductResponse
      >(functions, routerCallableUrl('productCatalog', 'createProduct'));

      const result = await create(input);

      // Add the new product to state
      setProductsState((prev) => {
        if (prev.status !== 'success') return prev;
        return {
          ...prev,
          data: [result.data.product, ...prev.data],
        };
      });

      return result.data.product;
    },
    [],
  );

  const updateProduct = useCallback(
    async (input: UpdateProductInput): Promise<Product> => {
      const functions = getMapleFunctions();
      const update = httpsCallableFromURL<
        UpdateProductRequest,
        UpdateProductResponse
      >(functions, routerCallableUrl('productCatalog', 'updateProduct'));

      const result = await update(input);

      // Update the product in state
      setProductsState((prev) => {
        if (prev.status !== 'success') return prev;
        return {
          ...prev,
          data: prev.data.map((p) =>
            p.id === result.data.product.id ? result.data.product : p,
          ),
        };
      });

      return result.data.product;
    },
    [],
  );

  /** Put a draft in Square so it can be sold at the register (#380). */
  const makeProductSellable = useCallback(
    async (id: string): Promise<Product> => {
      const functions = getMapleFunctions();
      const makeSellable = httpsCallableFromURL<
        MakeProductSellableRequest,
        MakeProductSellableResponse
      >(functions, routerCallableUrl('productCatalog', 'makeProductSellable'));

      const result = await makeSellable({ id });

      setProductsState((prev) => {
        if (prev.status !== 'success') return prev;
        return {
          ...prev,
          data: prev.data.map((p) =>
            p.id === result.data.product.id ? result.data.product : p,
          ),
        };
      });

      return result.data.product;
    },
    [],
  );

  /**
   * Register codes for stock already in Square (#381). A dry run only counts;
   * a real run writes the codes, then reloads the products to show them.
   */
  const assignRegisterCodes = useCallback(
    async (dryRun: boolean): Promise<AssignRegisterCodesResponse> => {
      const functions = getMapleFunctions();
      const assign = httpsCallableFromURL<
        AssignRegisterCodesRequest,
        AssignRegisterCodesResponse
      >(functions, routerCallableUrl('productCatalog', 'assignRegisterCodes'));

      const result = await assign({ dryRun });
      if (!dryRun && result.data.assigned.length > 0) {
        await fetchProducts();
      }
      return result.data;
    },
    [fetchProducts],
  );

  /**
   * Bulk import from the walkthrough CSV (#382). Every row becomes a draft;
   * nothing reaches Square. Reloads the products when anything was created.
   */
  const importProducts = useCallback(
    async (products: ImportProductInput[]): Promise<ImportProductsResponse> => {
      const functions = getMapleFunctions();
      const call = httpsCallableFromURL<
        ImportProductsRequest,
        ImportProductsResponse
      >(functions, routerCallableUrl('products', 'importProducts'));
      const result = await call({ products });
      if (result.data.created.length > 0) await fetchProducts();
      return result.data;
    },
    [fetchProducts],
  );

  /**
   * Puts every complete, counted draft in Square at once (#382). A dry run only
   * lists them; a real run reloads the products afterwards.
   */
  const makeProductsSellable = useCallback(
    async (dryRun: boolean): Promise<MakeProductsSellableResponse> => {
      const functions = getMapleFunctions();
      const call = httpsCallableFromURL<
        MakeProductsSellableRequest,
        MakeProductsSellableResponse
      >(
        functions,
        routerCallableUrl('productCatalog', 'makeProductsSellable'),
        {
          // Matches the router's 540s: a big batch takes minutes, not seconds.
          timeout: 540_000,
        },
      );
      if (dryRun) return (await call({ dryRun })).data;
      try {
        return (await call({ dryRun })).data;
      } finally {
        // Reload even when the call fails: the server may have sold some or
        // all of the batch before the answer was lost, and the table should
        // show what is really in Square.
        await fetchProducts();
      }
    },
    [fetchProducts],
  );

  /** Splits a draft into more specific products, carrying the quantity (#382). */
  const splitProduct = useCallback(
    async (id: string, parts: SplitPart[]): Promise<SplitProductResponse> => {
      const functions = getMapleFunctions();
      const call = httpsCallableFromURL<
        SplitProductRequest,
        SplitProductResponse
      >(functions, routerCallableUrl('products', 'splitProduct'));
      const result = await call({ id, parts });
      await fetchProducts();
      return result.data;
    },
    [fetchProducts],
  );

  const deleteProduct = useCallback(async (id: string): Promise<void> => {
    const functions = getMapleFunctions();
    const del = httpsCallableFromURL<
      DeleteProductRequest,
      DeleteProductResponse
    >(functions, routerCallableUrl('products', 'deleteProduct'));

    await del({ id });

    // Remove the product from state
    setProductsState((prev) => {
      if (prev.status !== 'success') return prev;
      return {
        ...prev,
        data: prev.data.filter((p) => p.id !== id),
      };
    });
  }, []);

  // Fetch products on mount
  useEffect(() => {
    fetchProducts();
  }, [fetchProducts]);

  return {
    productsState,
    fetchProducts,
    createProduct,
    updateProduct,
    makeProductSellable,
    assignRegisterCodes,
    importProducts,
    makeProductsSellable,
    splitProduct,
    deleteProduct,
  };
}

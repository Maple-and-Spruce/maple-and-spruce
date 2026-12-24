'use client';

import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Product,
  CreateProductInput,
  UpdateProductInput,
  ImportProductInput,
  SplitPart,
} from '@maple/ts/domain';
import type {
  AssignRegisterCodesResponse,
  ImportProductsResponse,
  MakeProductsSellableResponse,
  SplitProductResponse,
} from '@maple/ts/firebase/api-types';
import { createClient, productCatalogApi, productsApi } from '@maple/ts/firebase/api-contract';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const PRODUCTS_KEY = ['products'];

/** A bulk run can take minutes. Matches the router's own 540s limit. */
const BULK_TIMEOUT_MS = 540_000;

const api = createClient(productsApi, callRoute);
const catalog = createClient(productCatalogApi, callRoute);
const bulkCatalog = createClient(productCatalogApi, (router, route, data) =>
  callRoute(router, route, data, { timeout: BULK_TIMEOUT_MS })
);

/**
 * Reloads products after something other than `useProducts` changed them: a
 * sale, a photo, Etsy, a resolved conflict. Without it, inventory would show
 * the old copy until it goes stale.
 */
export function useRefreshProducts(): () => Promise<void> {
  const queryClient = useQueryClient();
  return useCallback(
    () => queryClient.invalidateQueries({ queryKey: PRODUCTS_KEY }),
    [queryClient]
  );
}

/** The shop's products and the calls that change them. */
export function useProducts() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: PRODUCTS_KEY,
    queryFn: async () => (await api.getProducts({})).products,
  });

  const writes = useMemo(() => {
    const list = cachedList<Product>(queryClient, PRODUCTS_KEY);
    return {
      fetchProducts: list.reload,

      createProduct: async (input: CreateProductInput): Promise<Product> => {
        const { product } = await catalog.createProduct(input);
        list.add(product);
        return product;
      },

      updateProduct: async (input: UpdateProductInput): Promise<Product> => {
        const { product } = await catalog.updateProduct(input);
        list.replace(product);
        return product;
      },

      /** Put a draft in Square so it can be sold at the register (#380). */
      makeProductSellable: async (id: string): Promise<Product> => {
        const { product } = await catalog.makeProductSellable({ id });
        list.replace(product);
        return product;
      },

      /**
       * Register codes for stock already in Square (#381). A dry run only counts;
       * a real run writes the codes, then reloads the products to show them.
       */
      assignRegisterCodes: async (dryRun: boolean): Promise<AssignRegisterCodesResponse> => {
        const result = await catalog.assignRegisterCodes({ dryRun });
        if (!dryRun && result.assigned.length > 0) await list.reload();
        return result;
      },

      /**
       * Bulk import from the walkthrough CSV (#382). Every row becomes a draft;
       * nothing reaches Square. Reloads the products when anything was created.
       */
      importProducts: async (products: ImportProductInput[]): Promise<ImportProductsResponse> => {
        const result = await api.importProducts({ products });
        if (result.created.length > 0) await list.reload();
        return result;
      },

      /**
       * Puts every complete, counted draft in Square at once (#382). A dry run only
       * lists them; a real run reloads the products afterwards.
       */
      makeProductsSellable: async (dryRun: boolean): Promise<MakeProductsSellableResponse> => {
        try {
          return await bulkCatalog.makeProductsSellable({ dryRun });
        } finally {
          // Reload even when the call fails: the server may have sold some or
          // all of the batch before the answer was lost, and the table should
          // show what is really in Square.
          if (!dryRun) await list.reload();
        }
      },

      /** Splits a draft into more specific products, carrying the quantity (#382). */
      splitProduct: async (id: string, parts: SplitPart[]): Promise<SplitProductResponse> => {
        const result = await api.splitProduct({ id, parts });
        await list.reload();
        return result;
      },

      deleteProduct: async (id: string): Promise<void> => {
        await api.deleteProduct({ id });
        list.remove(id);
      },
    };
  }, [queryClient]);

  return { productsState: useRequestState(query, 'Failed to fetch products'), ...writes };
}

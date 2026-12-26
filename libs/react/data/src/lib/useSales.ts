'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Sale, SaleSource } from '@maple/ts/domain';
import type { RecordProductSaleRequest } from '@maple/ts/firebase/api-types';
import { createClient, productsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useConfirmedRequestState } from './use-request-state';
import { useRefreshProducts } from './useProducts';

const api = createClient(productsApi, callRoute);

export interface UseSalesOptions {
  artistId?: string;
  source?: SaleSource;
  /** ISO date string */
  from?: string;
  /** ISO date string */
  to?: string;
}

const SALES_KEY = ['sales'];

/**
 * Hook for fetching and recording sales. Filters are passed straight
 * through to `getSales`; manual sales are recorded via `recordSale`.
 *
 * Confirmed, never remembered: the totals say what artists are owed.
 */
export function useSales({ artistId, source, from, to }: UseSalesOptions = {}) {
  const queryClient = useQueryClient();
  const refreshProducts = useRefreshProducts();
  const query = useQuery({
    queryKey: [...SALES_KEY, { artistId, source, from, to }],
    queryFn: async () => (await api.getSales({ artistId, source, from, to })).sales,
    // The register and Etsy sell too.
    staleTime: 0,
  });

  /**
   * Resolves once the list has reloaded, so the totals include the sale only
   * if it falls inside the filters. A failed reload does not fail the sale.
   */
  const recordSale = useCallback(
    async (request: RecordProductSaleRequest): Promise<Sale> => {
      const { sale } = await api.recordSale(request);
      // The sale took stock off the product.
      void refreshProducts();
      await queryClient.invalidateQueries({ queryKey: SALES_KEY });
      return sale;
    },
    [queryClient, refreshProducts]
  );

  return { salesState: useConfirmedRequestState(query, 'Failed to fetch sales'), recordSale };
}

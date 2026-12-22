'use client';

import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  HopeProduct,
  SaveHopeProductInput,
} from '@maple/ts/domain';
import type {
  GetHopeProductsRequest,
  GetHopeProductsResponse,
  SaveHopeProductRequest,
  SaveHopeProductResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { HOPE_PRODUCTS_KEY, HOPE_QUEUE_KEY } from './hope-keys';
import { useConfirmedRequestState } from './use-request-state';

function hydrate(product: HopeProduct): HopeProduct {
  return {
    ...product,
    createdAt: new Date(product.createdAt),
    updatedAt: new Date(product.updatedAt),
  };
}

const sortByName = (products: HopeProduct[]): HopeProduct[] =>
  [...products].sort((a, b) => a.name.localeCompare(b.name));

/**
 * The studio's EMA portal products (WV Hope Scholarship): what each Hope
 * lesson is worth. Routes on the `hope` router.
 *
 * Confirmed: these are the prices the state is invoiced at.
 */
export function useHopeProducts() {
  const queryClient = useQueryClient();
  const [isSaving, setIsSaving] = useState(false);
  const query = useQuery({
    queryKey: HOPE_PRODUCTS_KEY,
    queryFn: async () =>
      (
        await callRoute<GetHopeProductsRequest, GetHopeProductsResponse>(
          'hope', 'getHopeProducts', {}
        )
      ).products.map(hydrate),
    select: sortByName,
    staleTime: 0,
  });

  /** Resolves once the queue has reloaded too: it is priced from these. */
  const saveProduct = useCallback(
    async (input: SaveHopeProductInput): Promise<HopeProduct> => {
      setIsSaving(true);
      try {
        const response = await callRoute<SaveHopeProductRequest, SaveHopeProductResponse>(
          'hope', 'saveHopeProduct', input
        );
        const saved = hydrate(response.product);
        queryClient.setQueryData<HopeProduct[]>(
          HOPE_PRODUCTS_KEY,
          (products) => products && [...products.filter((p) => p.id !== saved.id), saved]
        );
        await queryClient.invalidateQueries({ queryKey: HOPE_QUEUE_KEY });
        return saved;
      } finally {
        setIsSaving(false);
      }
    },
    [queryClient]
  );

  return {
    productsState: useConfirmedRequestState(query, 'Could not load EMA products'),
    isSaving,
    saveProduct,
  };
}

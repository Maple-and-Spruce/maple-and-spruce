'use client';

import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RequestStateUtil } from '@maple/ts/domain';
import type { ListEtsyListingsRequest } from '@maple/ts/firebase/api-types';
import { createClient, etsyApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

export interface UseEtsyListingsOptions {
  /** Listing state to fetch (default: 'active'). */
  state?: ListEtsyListingsRequest['state'];
  /** Page size (default: 100; Etsy API max). */
  limit?: number;
}

const api = createClient(etsyApi, callRoute);
const ETSY_LISTINGS_KEY = ['etsyListings'];

/**
 * Fetches the connected Etsy shop's listings with sync info (imported
 * into our Product catalog yet? single-variant?). Read-only — the import
 * action is exposed via `useEtsyImport`.
 */
export function useEtsyListings({
  state = 'active',
  limit = 100,
}: UseEtsyListingsOptions = {}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...ETSY_LISTINGS_KEY, { state, limit }],
    queryFn: () => api.listEtsyListings({ state, limit }),
    // Listings change on Etsy too.
    staleTime: 0,
  });
  const pageState = useRequestState(query, 'Failed to fetch Etsy listings');

  return {
    listingsState: useMemo(
      () => RequestStateUtil.map(pageState, (page) => page.listings),
      [pageState]
    ),
    total: pageState.status === 'success' ? pageState.data.total : 0,
    fetchListings: useCallback(
      () => queryClient.invalidateQueries({ queryKey: ETSY_LISTINGS_KEY }),
      [queryClient]
    ),
  };
}

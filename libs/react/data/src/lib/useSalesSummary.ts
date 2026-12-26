'use client';

import { useQuery } from '@tanstack/react-query';
import { createClient, productCatalogApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { today } from './today';
import { useRequestState } from './use-request-state';

const api = createClient(productCatalogApi, callRoute);

/** Each load reads two months of Square orders, so coming back to Home reuses it. */
const SALES_SUMMARY_FRESH_MS = 5 * 60_000;

/**
 * Square sales for today, 7 days and this month (#235), for the Sales card on
 * Home. One request covers all three, so switching period asks for nothing.
 */
export function useSalesSummary() {
  const query = useQuery({
    // The day is in the key so a page left open overnight starts a new "today".
    queryKey: ['salesSummary', today().key],
    queryFn: () => api.getSalesSummary({}),
    staleTime: SALES_SUMMARY_FRESH_MS,
  });
  return { salesState: useRequestState(query, 'Failed to fetch sales') };
}

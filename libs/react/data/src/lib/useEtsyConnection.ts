'use client';

import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { EtsyAuthCallbackRequest } from '@maple/ts/firebase/api-types';
import { createClient, etsyApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useActionState, useRequestState } from './use-request-state';

const api = createClient(etsyApi, callRoute);
const CONNECTION_KEY = ['etsyConnection'];

/**
 * The Etsy OAuth connection: its status, and the steps to connect.
 *
 * The three actions report failure through their own state and resolve to
 * `null`, rather than throwing.
 */
export function useEtsyConnection() {
  const queryClient = useQueryClient();
  const refreshConnection = () =>
    queryClient.invalidateQueries({ queryKey: CONNECTION_KEY });

  const connection = useQuery({
    queryKey: CONNECTION_KEY,
    queryFn: () => api.getEtsyConnectionStatus({}),
    // The token expires on its own, so an old "connected" may be wrong.
    staleTime: 0,
  });

  const authUrl = useMutation({
    mutationFn: () => api.etsyAuthUrl({}),
  });
  const callback = useMutation({
    mutationFn: (request: EtsyAuthCallbackRequest) => api.etsyAuthCallback(request),
    onSuccess: refreshConnection,
  });
  const shopId = useMutation({
    mutationFn: () => api.refreshEtsyShopId({}),
    // So the page picks up the new shop ID.
    onSuccess: refreshConnection,
  });

  const { mutateAsync: getAuthUrl } = authUrl;
  const { mutateAsync: sendCallback } = callback;
  const { mutateAsync: refreshId } = shopId;

  return {
    connectionState: useRequestState(connection, 'Failed to fetch Etsy connection status'),
    authUrlState: useActionState(authUrl, 'Failed to generate auth URL'),
    callbackState: useActionState(callback, 'Failed to complete Etsy authorization'),
    refreshShopIdState: useActionState(shopId, 'Failed to refresh Etsy shop ID'),
    generateAuthUrl: useCallback(() => getAuthUrl().catch(() => null), [getAuthUrl]),
    handleCallback: useCallback(
      (code: string, state: string) => sendCallback({ code, state }).catch(() => null),
      [sendCallback]
    ),
    refreshShopId: useCallback(() => refreshId().catch(() => null), [refreshId]),
  };
}

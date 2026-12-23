'use client';

import { useState, useCallback } from 'react';
import type { RequestState, Product } from '@maple/ts/domain';
import type {
  PushProductToEtsyResponse,
  UpdateEtsyListingResponse,
} from '@maple/ts/firebase/api-types';
import { createClient, etsyApi } from '@maple/ts/firebase/api-contract';
import { errorMessageFor } from '@maple/ts/domain';
import { callRoute } from './call-route';
import { useRefreshProducts } from './useProducts';

const api = createClient(etsyApi, callRoute);

/**
 * Push a Firestore product to Etsy as a (draft) listing, or update an
 * existing listing. Tracks an in-flight RequestState per call site so
 * a single Push button knows when its own request is loading.
 */
export function useEtsyPush() {
  const [pushState, setPushState] = useState<
    RequestState<PushProductToEtsyResponse>
  >({ status: 'idle' });
  const [updateState, setUpdateState] = useState<
    RequestState<UpdateEtsyListingResponse>
  >({ status: 'idle' });

  const refreshProducts = useRefreshProducts();
  const pushToEtsy = useCallback(
    async (
      productId: string,
      activateAfterPush = false
    ): Promise<PushProductToEtsyResponse> => {
      setPushState({ status: 'loading' });
      try {
        const result = await api.pushProductToEtsy({ productId, activateAfterPush });
        // A refusal (e.g. the Etsy checklist is incomplete, #383) comes back
        // as `success: false` with a reason; show it as the error it is.
        setPushState(
          result.success
            ? { status: 'success', data: result }
            : { status: 'error', error: result.error ?? 'Etsy refused the listing' }
        );
        return result;
      } catch (error) {
        const message =
          errorMessageFor(error, 'Failed to push to Etsy');
        setPushState({ status: 'error', error: message });
        throw error;
      } finally {
        void refreshProducts();
      }
    },
    [refreshProducts]
  );

  const updateEtsyListing = useCallback(
    async (productId: string): Promise<UpdateEtsyListingResponse> => {
      setUpdateState({ status: 'loading' });
      try {
        const result = await api.updateEtsyListing({ productId });
        setUpdateState(
          result.success
            ? { status: 'success', data: result }
            : { status: 'error', error: result.error ?? 'Etsy refused the update' }
        );
        return result;
      } catch (error) {
        const message =
          errorMessageFor(error, 'Failed to update Etsy listing');
        setUpdateState({ status: 'error', error: message });
        throw error;
      } finally {
        void refreshProducts();
      }
    },
    [refreshProducts]
  );

  const reset = useCallback(() => {
    setPushState({ status: 'idle' });
    setUpdateState({ status: 'idle' });
  }, []);

  /** Convenience: pick whichever response carries the updated product. */
  const lastProduct: Product | undefined =
    pushState.status === 'success'
      ? pushState.data.product
      : updateState.status === 'success'
        ? updateState.data.product
        : undefined;

  return {
    pushState,
    updateState,
    pushToEtsy,
    updateEtsyListing,
    reset,
    lastProduct,
  };
}

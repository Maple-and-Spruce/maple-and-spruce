'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Payout, PayoutStatus } from '@maple/ts/domain';
import { createClient, payoutsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useLiveRequestState } from './use-request-state';

const api = createClient(payoutsApi, callRoute);

export interface UseArtistPayoutsOptions {
  /** Filter by artist ID */
  artistId?: string;
  /** Filter by payout status */
  status?: PayoutStatus;
}

const ARTIST_PAYOUTS_KEY = ['artistPayouts'];

/**
 * Hook for managing artist payouts: fetch, generate, and record as paid.
 *
 * Read live, so a payout just marked paid cannot keep its Mark Paid button
 * while the list reloads. Each write resolves once the list has reloaded.
 */
export function useArtistPayouts({ artistId, status }: UseArtistPayoutsOptions = {}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...ARTIST_PAYOUTS_KEY, { artistId, status }],
    queryFn: async () => (await api.getArtistPayouts({ artistId, status })).payouts,
    staleTime: 0,
  });

  const writes = useMemo(() => {
    const reloaded = async ({ payout }: { payout: Payout }): Promise<Payout> => {
      await queryClient.invalidateQueries({ queryKey: ARTIST_PAYOUTS_KEY });
      return payout;
    };
    return {
      generatePayout: async (
        targetArtistId: string,
        periodStart: Date,
        periodEnd: Date
      ): Promise<Payout> =>
        reloaded(
          await api.generateArtistPayout({
            artistId: targetArtistId,
            periodStart: periodStart.toISOString(),
            periodEnd: periodEnd.toISOString(),
          })
        ),
      markAsPaid: async (
        payoutId: string,
        paymentMethod: string,
        paymentReference?: string
      ): Promise<Payout> =>
        reloaded(
          await api.markArtistPayoutPaid({ payoutId, paymentMethod, paymentReference })
        ),
    };
  }, [queryClient]);

  return { payoutsState: useLiveRequestState(query, 'Failed to fetch payouts'), ...writes };
}

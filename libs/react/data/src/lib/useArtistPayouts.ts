'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Payout, PayoutStatus } from '@maple/ts/domain';
import type {
  GetPayoutsRequest,
  GetPayoutsResponse,
  GeneratePayoutRequest,
  GeneratePayoutResponse,
  MarkPayoutPaidRequest,
  MarkPayoutPaidResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useLiveRequestState } from './use-request-state';

export interface UseArtistPayoutsOptions {
  /** Filter by artist ID */
  artistId?: string;
  /** Filter by payout status */
  status?: PayoutStatus;
}

/**
 * Rehydrate date fields on a payout -- they arrive as ISO strings over the wire.
 */
function hydratePayout(payout: Payout): Payout {
  return {
    ...payout,
    periodStart: new Date(payout.periodStart),
    periodEnd: new Date(payout.periodEnd),
    createdAt: new Date(payout.createdAt),
    updatedAt: new Date(payout.updatedAt),
    paidAt: payout.paidAt ? new Date(payout.paidAt) : undefined,
  };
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
    queryFn: async () =>
      (
        await callRoute<GetPayoutsRequest, GetPayoutsResponse>('payouts', 'getArtistPayouts', {
          artistId,
          status,
        })
      ).payouts.map(hydratePayout),
    staleTime: 0,
  });

  const writes = useMemo(() => {
    const reloaded = async ({ payout }: { payout: Payout }): Promise<Payout> => {
      await queryClient.invalidateQueries({ queryKey: ARTIST_PAYOUTS_KEY });
      return hydratePayout(payout);
    };
    return {
      generatePayout: async (
        targetArtistId: string,
        periodStart: Date,
        periodEnd: Date
      ): Promise<Payout> =>
        reloaded(
          await callRoute<GeneratePayoutRequest, GeneratePayoutResponse>(
            'payouts', 'generateArtistPayout', {
              artistId: targetArtistId,
              periodStart: periodStart.toISOString(),
              periodEnd: periodEnd.toISOString(),
            }
          )
        ),
      markAsPaid: async (
        payoutId: string,
        paymentMethod: string,
        paymentReference?: string
      ): Promise<Payout> =>
        reloaded(
          await callRoute<MarkPayoutPaidRequest, MarkPayoutPaidResponse>(
            'payouts', 'markArtistPayoutPaid', { payoutId, paymentMethod, paymentReference }
          )
        ),
    };
  }, [queryClient]);

  return { payoutsState: useLiveRequestState(query, 'Failed to fetch payouts'), ...writes };
}

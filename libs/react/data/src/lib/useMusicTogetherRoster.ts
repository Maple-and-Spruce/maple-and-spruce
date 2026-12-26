'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createClient,
  musicTogetherApi,
  musicTogetherPaymentsApi,
} from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { MT_ROSTER_KEY, MT_SECTIONS_KEY } from './music-together-keys';
import { useLiveRequestState } from './use-request-state';
import type {
  CancelMusicTogetherRegistrationResponse,
  WaiveMusicTogetherInstallmentResponse,
} from '@maple/ts/firebase/api-types';

const api = createClient(musicTogetherApi, callRoute);
const payments = createClient(musicTogetherPaymentsApi, callRoute);

/**
 * Hook that loads a Music Together section's roster (enrolled families +
 * scheduled-charge status). Pass `undefined` to stay idle (no section open).
 *
 * Read live each time and dropped when closed: refunds are worked out from it,
 * and it holds children's names and birthdays.
 */
export function useMusicTogetherRoster(sectionId: string | undefined) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...MT_ROSTER_KEY, sectionId],
    queryFn: () => api.getMusicTogetherRoster({ sectionId: sectionId as string }),
    enabled: !!sectionId,
    staleTime: 0,
    gcTime: 0,
  });

  /**
   * Cancel a family's registration with an optional refund. Omit `refundCents`
   * to apply the program's policy refund (paid − $25 before the first class;
   * $0 after); pass an explicit amount for a partial/full refund.
   *
   * Resolves once the roster has reloaded. If that reload fails the roster
   * says so, but this still resolves: the refund itself went through.
   */
  const cancelRegistration = useCallback(
    async (
      registrationId: string,
      refundCents?: number
    ): Promise<CancelMusicTogetherRegistrationResponse> => {
      let result: CancelMusicTogetherRegistrationResponse;
      try {
        result = await payments.cancelMusicTogetherRegistration({
          registrationId,
          ...(refundCents !== undefined ? { refundCents } : {}),
        });
      } catch (error) {
        // Part of the refund may have gone through, and the roster shows it.
        void queryClient.invalidateQueries({ queryKey: MT_ROSTER_KEY });
        throw error;
      }
      // The section list counts enrolled families.
      void queryClient.invalidateQueries({ queryKey: MT_SECTIONS_KEY });
      await queryClient.invalidateQueries({ queryKey: MT_ROSTER_KEY });
      return result;
    },
    [queryClient]
  );

  /**
   * Forgive one scheduled installment without cancelling the registration —
   * the family keeps its seat and simply never owes this charge. Used for
   * comped tuition (the pilot-semester half-off, legacy #791). Resolves once
   * the roster shows the charge as waived.
   */
  const waiveInstallment = useCallback(
    async (chargeId: string, reason?: string): Promise<WaiveMusicTogetherInstallmentResponse> => {
      const result = await api.waiveMusicTogetherInstallment({
        chargeId,
        ...(reason ? { reason } : {}),
      });
      await queryClient.invalidateQueries({ queryKey: MT_ROSTER_KEY });
      return result;
    },
    [queryClient]
  );

  return {
    rosterState: useLiveRequestState(query, 'Failed to fetch roster'),
    cancelRegistration,
    waiveInstallment,
  };
}

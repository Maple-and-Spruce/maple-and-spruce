'use client';

import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { callFunction } from './call-route';
import { hydrateMusicTogetherSection } from './hydrate-music-together';
import { MT_ROSTER_KEY, MT_SECTIONS_KEY } from './music-together-keys';
import { useLiveRequestState } from './use-request-state';
import type {
  GetMusicTogetherRosterRequest,
  GetMusicTogetherRosterResponse,
  MusicTogetherRosterEntry,
  CancelMusicTogetherRegistrationRequest,
  CancelMusicTogetherRegistrationResponse,
  WaiveMusicTogetherInstallmentRequest,
  WaiveMusicTogetherInstallmentResponse,
} from '@maple/ts/firebase/api-types';

/** Hydrate ISO date strings in a roster entry back into Dates. */
function hydrateEntry(entry: MusicTogetherRosterEntry): MusicTogetherRosterEntry {
  return {
    ...entry,
    registration: {
      ...entry.registration,
      children: (entry.registration.children ?? []).map((c) => ({
        name: c.name,
        dob: new Date(c.dob),
      })),
      createdAt: new Date(entry.registration.createdAt),
      updatedAt: new Date(entry.registration.updatedAt),
    },
    charges: (entry.charges ?? []).map((c) => ({
      ...c,
      dueAt: new Date(c.dueAt),
    })),
  };
}

/** The response with its dates back, ready for the refund sums. */
function hydrateRoster(roster: GetMusicTogetherRosterResponse): GetMusicTogetherRosterResponse {
  return {
    // MUST be hydrated, not passed through: RosterDialog feeds this section to
    // `mtSectionFirstSessionAt` -> `mtRefundCents`, which calls `.getTime()`.
    // A raw callable response leaves the sessions as ISO strings and that call
    // throws, taking the page down when an admin opens Cancel / refund.
    section: hydrateMusicTogetherSection(roster.section),
    entries: roster.entries.map(hydrateEntry),
    waitlist: (roster.waitlist ?? []).map((w) => ({
      ...w,
      createdAt: new Date(w.createdAt),
    })),
  };
}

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
    queryFn: async () =>
      hydrateRoster(
        await callFunction<GetMusicTogetherRosterRequest, GetMusicTogetherRosterResponse>(
          'getMusicTogetherRoster', { sectionId: sectionId as string }
        )
      ),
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
      const result = await callFunction<
        CancelMusicTogetherRegistrationRequest,
        CancelMusicTogetherRegistrationResponse
      >('cancelMusicTogetherRegistration', {
        registrationId,
        ...(refundCents !== undefined ? { refundCents } : {}),
      });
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
      const result = await callFunction<
        WaiveMusicTogetherInstallmentRequest,
        WaiveMusicTogetherInstallmentResponse
      >('waiveMusicTogetherInstallment', { chargeId, ...(reason ? { reason } : {}) });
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

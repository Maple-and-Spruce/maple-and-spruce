'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  RequestState,
  Registration,
  UpdateRegistrationInput,
  RegistrationStatus,
  RegistrationSource,
} from '@maple/ts/domain';
import type {
  MoveRegistrationRequest,
  MoveRegistrationResponse,
  RegistrationMoveTarget,
} from '@maple/ts/firebase/api-types';
import {
  createClient,
  registrationPaymentsApi,
  registrationsApi,
} from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useConfirmedRequestState, useRequestState } from './use-request-state';
import { WAITLIST_KEY } from './waitlist-key';

const api = createClient(registrationsApi, callRoute);
const payments = createClient(registrationPaymentsApi, callRoute);

const REGISTRATIONS_KEY = ['registrations'];
const MOVE_TARGETS_KEY = ['registrationMoveTargets'];

/**
 * Filters for fetching registrations
 */
export interface UseRegistrationsFilters {
  classId?: string;
  status?: RegistrationStatus;
  customerEmail?: string;
  source?: RegistrationSource;
}

export interface UseRegistrationsOptions {
  /**
   * Wait for the server instead of showing remembered registrations. Use it
   * where refunds are made: how much is left to give back comes from the
   * registration on screen.
   */
  confirmed?: boolean;
}

/**
 * Hook for managing registration operations (admin)
 *
 * After a save the row on screen becomes the server's reply, and the list is
 * deliberately not reloaded: with a status filter on, a reload would drop the
 * registration just refunded and close its dialog before the result was read.
 */
export function useRegistrations(
  filters: UseRegistrationsFilters = {},
  { confirmed = false }: UseRegistrationsOptions = {}
) {
  const queryClient = useQueryClient();
  const { classId, status, customerEmail, source } = filters;
  const query = useQuery({
    queryKey: [...REGISTRATIONS_KEY, { classId, status, customerEmail, source }],
    queryFn: async () =>
      (await api.getRegistrations({ classId, status, customerEmail, source })).registrations,
    // Families register from the public site and at the register.
    staleTime: 0,
  });

  const writes = useMemo(() => {
    const key = [...REGISTRATIONS_KEY, { classId, status, customerEmail, source }];
    const saved = async (registration: Registration): Promise<void> => {
      // An older load still on its way must not undo this.
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<Registration[]>(key, (registrations) =>
        registrations?.map((r) => (r.id === registration.id ? registration : r))
      );
    };

    return {
      updateRegistration: async (input: UpdateRegistrationInput): Promise<Registration> => {
        const { registration } = await api.updateRegistration(input);
        await saved(registration);
        return registration;
      },

      cancelRegistration: async (
        id: string,
        refund: boolean,
        refundedInSquare = false,
        /** Refund less than everything left; omit for a full refund. */
        refundCents?: number
      ): Promise<{ registration: Registration; refundId?: string }> => {
        const { registration, refundId } = await payments.cancelRegistration({
          id,
          refund,
          ...(refundedInSquare && { refundedInSquare }),
          ...(refund && refundCents !== undefined && { refundCents }),
        });
        await saved(registration);
        // A freed seat is what the waitlist is waiting for.
        void queryClient.invalidateQueries({ queryKey: WAITLIST_KEY });
        return { registration, refundId };
      },

      /** Move it to another class. The new registration joins this list if it belongs on it. */
      moveRegistration: async (
        request: MoveRegistrationRequest
      ): Promise<MoveRegistrationResponse> => {
        const moved = await api.moveRegistration(request);
        await saved(moved.original);
        const { registration } = moved;
        const belongs =
          (!classId || classId === registration.classId) &&
          (!status || status === registration.status) &&
          (!customerEmail || customerEmail === registration.customerEmail) &&
          (!source || source === registration.source);
        if (belongs) {
          queryClient.setQueryData<Registration[]>(key, (registrations) =>
            registrations?.some((r) => r.id === registration.id)
              ? registrations
              : registrations && [registration, ...registrations]
          );
        }
        // Every other list, the other class's roster among them.
        void queryClient.invalidateQueries({
          queryKey: REGISTRATIONS_KEY,
          predicate: (other) => JSON.stringify(other.queryKey) !== JSON.stringify(key),
        });
        void queryClient.invalidateQueries({ queryKey: MOVE_TARGETS_KEY });
        void queryClient.invalidateQueries({ queryKey: WAITLIST_KEY });
        return moved;
      },
    };
  }, [queryClient, classId, status, customerEmail, source]);

  const remembered = useRequestState(query, 'Failed to fetch registrations');
  const fresh = useConfirmedRequestState(query, 'Failed to fetch registrations');
  return { registrationsState: confirmed ? fresh : remembered, ...writes };
}

/**
 * The classes a registration could move to, soonest first. `null` fetches
 * nothing. Confirmed: open spots remembered from earlier may be gone.
 */
export function useRegistrationMoveTargets(
  registrationId: string | null
): RequestState<RegistrationMoveTarget[]> {
  const query = useQuery({
    queryKey: [...MOVE_TARGETS_KEY, registrationId],
    queryFn: async () =>
      (await api.getRegistrationMoveTargets({ id: registrationId as string })).targets,
    enabled: registrationId !== null,
    staleTime: 0,
  });
  return useConfirmedRequestState(query, 'Failed to load the classes');
}

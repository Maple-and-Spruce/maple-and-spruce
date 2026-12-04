'use client';

import { useState, useCallback, useEffect } from 'react';
import { httpsCallable } from 'firebase/functions';
import { getMapleFunctions } from '@maple/ts/firebase/firebase-config';
import { callDeduped } from './call-deduped';
import type {
  Registration,
  UpdateRegistrationInput,
  RegistrationStatus,
  RegistrationSource,
  RequestState,
} from '@maple/ts/domain';
import type {
  GetRegistrationsRequest,
  GetRegistrationsResponse,
  UpdateRegistrationRequest,
  UpdateRegistrationResponse,
  CancelRegistrationRequest,
  CancelRegistrationResponse,
} from '@maple/ts/firebase/api-types';
import { errorMessageFor } from '@maple/ts/domain';

/**
 * Filters for fetching registrations
 */
export interface UseRegistrationsFilters {
  classId?: string;
  status?: RegistrationStatus;
  customerEmail?: string;
  source?: RegistrationSource;
}

/**
 * Hook for managing registration operations (admin)
 */
export function useRegistrations(filters?: UseRegistrationsFilters) {
  const [registrationsState, setRegistrationsState] = useState<
    RequestState<Registration[]>
  >({
    status: 'idle',
  });

  const fetchRegistrations = useCallback(async () => {
    setRegistrationsState({ status: 'loading' });

    try {
      const result = await callDeduped<
        GetRegistrationsRequest,
        GetRegistrationsResponse
      >('getRegistrations', {
        classId: filters?.classId,
        status: filters?.status,
        customerEmail: filters?.customerEmail,
        source: filters?.source,
      });
      setRegistrationsState({
        status: 'success',
        data: result.data.registrations,
      });
    } catch (error) {
      console.error('Failed to fetch registrations:', error);
      setRegistrationsState({
        status: 'error',
        error:
          errorMessageFor(error, 'Failed to fetch registrations'),
      });
    }
  }, [
    filters?.classId,
    filters?.status,
    filters?.customerEmail,
    filters?.source,
  ]);

  const updateRegistration = useCallback(
    async (input: UpdateRegistrationInput): Promise<Registration> => {
      const functions = getMapleFunctions();
      const update = httpsCallable<
        UpdateRegistrationRequest,
        UpdateRegistrationResponse
      >(functions, 'updateRegistration');

      const result = await update(input);

      setRegistrationsState((prev) => {
        if (prev.status !== 'success') return prev;
        return {
          ...prev,
          data: prev.data.map((r) =>
            r.id === result.data.registration.id
              ? result.data.registration
              : r
          ),
        };
      });

      return result.data.registration;
    },
    []
  );

  const cancelRegistration = useCallback(
    async (
      id: string,
      refund: boolean,
      refundedInSquare = false,
      /** Refund less than everything left; omit for a full refund. */
      refundCents?: number
    ): Promise<{ registration: Registration; refundId?: string }> => {
      const functions = getMapleFunctions();
      const cancel = httpsCallable<
        CancelRegistrationRequest,
        CancelRegistrationResponse
      >(functions, 'cancelRegistration');

      const result = await cancel({
        id,
        refund,
        ...(refundedInSquare && { refundedInSquare }),
        ...(refund && refundCents !== undefined && { refundCents }),
      });

      setRegistrationsState((prev) => {
        if (prev.status !== 'success') return prev;
        return {
          ...prev,
          data: prev.data.map((r) =>
            r.id === result.data.registration.id
              ? result.data.registration
              : r
          ),
        };
      });

      return {
        registration: result.data.registration,
        refundId: result.data.refundId,
      };
    },
    []
  );

  useEffect(() => {
    fetchRegistrations();
  }, [fetchRegistrations]);

  return {
    registrationsState,
    fetchRegistrations,
    updateRegistration,
    cancelRegistration,
  };
}

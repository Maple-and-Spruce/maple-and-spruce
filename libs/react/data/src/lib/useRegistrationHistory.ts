'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  errorMessageFor,
  type RegistrationActivity,
  type RequestState,
} from '@maple/ts/domain';
import type {
  GetRegistrationRequest,
  GetRegistrationResponse,
} from '@maple/ts/firebase/api-types';
import { callDeduped } from './call-deduped';

/**
 * A registration's history. Fetched when a registration is picked; call
 * `refetchHistory` after something that adds to it. `null` fetches nothing.
 */
export function useRegistrationHistory(registrationId: string | null): {
  historyState: RequestState<RegistrationActivity[]>;
  refetchHistory: () => Promise<void>;
} {
  const [historyState, setHistoryState] = useState<
    RequestState<RegistrationActivity[]>
  >({ status: 'idle' });
  // Only the newest request may answer, so switching registrations quickly
  // never shows one registration's history on another.
  const latest = useRef(0);

  const refetchHistory = useCallback(async () => {
    const request = ++latest.current;
    if (!registrationId) {
      setHistoryState({ status: 'idle' });
      return;
    }
    setHistoryState({ status: 'loading' });
    let next: RequestState<RegistrationActivity[]>;
    try {
      const result = await callDeduped<
        GetRegistrationRequest,
        GetRegistrationResponse
      >('getRegistration', { id: registrationId });
      // Absent only while an older server is still deployed.
      next = { status: 'success', data: result.data.activity ?? [] };
    } catch (error) {
      next = {
        status: 'error',
        error: errorMessageFor(error, 'Failed to load the history'),
      };
    }
    if (request === latest.current) setHistoryState(next);
  }, [registrationId]);

  useEffect(() => {
    void refetchHistory();
  }, [refetchHistory]);

  return { historyState, refetchHistory };
}

'use client';

import { useState, useCallback, useEffect } from 'react';
import { callDeduped } from './call-deduped';
import type { ClassWaitlistEntry, RequestState } from '@maple/ts/domain';
import type {
  GetClassWaitlistRequest,
  GetClassWaitlistResponse,
} from '@maple/ts/firebase/api-types';
import { errorMessageFor } from '@maple/ts/domain';

/**
 * Hook for reading a class's waitlist (admin). Returns the entries as a
 * RequestState plus the server-reported count. No mutations — the class
 * waitlist empties by itself when a spot opens and everyone is emailed.
 *
 * Pass `undefined`/empty `classId` to stay idle (e.g. before the route param
 * resolves) rather than firing a doomed request.
 */
export function useClassWaitlist(classId?: string) {
  const [waitlistState, setWaitlistState] = useState<
    RequestState<ClassWaitlistEntry[]>
  >({ status: 'idle' });

  const fetchWaitlist = useCallback(async () => {
    if (!classId) {
      setWaitlistState({ status: 'idle' });
      return;
    }

    setWaitlistState({ status: 'loading' });

    try {
      const result = await callDeduped<
        GetClassWaitlistRequest,
        GetClassWaitlistResponse
      >('getClassWaitlist', { classId });
      setWaitlistState({ status: 'success', data: result.data.entries });
    } catch (error) {
      console.error('Failed to fetch class waitlist:', error);
      setWaitlistState({
        status: 'error',
        error:
          errorMessageFor(error, 'Failed to fetch class waitlist'),
      });
    }
  }, [classId]);

  useEffect(() => {
    fetchWaitlist();
  }, [fetchWaitlist]);

  return { waitlistState, fetchWaitlist };
}

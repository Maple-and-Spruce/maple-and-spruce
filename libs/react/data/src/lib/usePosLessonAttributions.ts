'use client';

import { useState, useCallback, useEffect } from 'react';
import { httpsCallableFromURL } from 'firebase/functions';
import {
  getMapleFunctions,
  routerCallableUrl,
} from '@maple/ts/firebase/firebase-config';
import type {
  PosLessonAttribution,
  RequestState,
} from '@maple/ts/domain';
import type {
  GetPosLessonAttributionsRequest,
  GetPosLessonAttributionsResponse,
  PosLessonResolution,
  ResolvePosLessonAttributionRequest,
  ResolvePosLessonAttributionResponse,
} from '@maple/ts/firebase/api-types';
import { errorMessageFor } from '@maple/ts/domain';
import { usePosLessonAttributionSummary } from './usePosLessonAttributionSummary';

/**
 * Hook for the POS lesson attribution review queue (legacy #628): list + resolve
 * (attribute to a student, or dismiss), plus a status summary for the badge.
 */
export function usePosLessonAttributions() {
  const [attributionsState, setAttributionsState] = useState<
    RequestState<PosLessonAttribution[]>
  >({ status: 'idle' });
  const { summaryState, fetchSummary } = usePosLessonAttributionSummary();

  const fetchAttributions = useCallback(async () => {
    setAttributionsState({ status: 'loading' });
    try {
      const fn = httpsCallableFromURL<
        GetPosLessonAttributionsRequest,
        GetPosLessonAttributionsResponse
      >(getMapleFunctions(), routerCallableUrl('lessons', 'getPosLessonAttributions'));
      const result = await fn({});
      setAttributionsState({
        status: 'success',
        data: result.data.attributions,
      });
    } catch (error) {
      console.error('Failed to fetch POS lesson attributions:', error);
      setAttributionsState({
        status: 'error',
        error:
          errorMessageFor(error, 'Failed to fetch attributions'),
      });
    }
  }, []);

  const resolveAttribution = useCallback(
    async (
      attributionId: string,
      action: PosLessonResolution,
      opts?: { studentId?: string; notes?: string }
    ): Promise<PosLessonAttribution> => {
      const fn = httpsCallableFromURL<
        ResolvePosLessonAttributionRequest,
        ResolvePosLessonAttributionResponse
      >(getMapleFunctions(), routerCallableUrl('lessons', 'resolvePosLessonAttribution'));
      const result = await fn({
        attributionId,
        action,
        studentId: opts?.studentId,
        notes: opts?.notes,
      });

      setAttributionsState((prev) => {
        if (prev.status !== 'success') return prev;
        return {
          ...prev,
          data: prev.data.map((a) =>
            a.id === result.data.attribution.id ? result.data.attribution : a
          ),
        };
      });
      void fetchSummary();
      return result.data.attribution;
    },
    [fetchSummary]
  );

  useEffect(() => {
    fetchAttributions();
  }, [fetchAttributions]);

  return {
    attributionsState,
    summaryState,
    fetchAttributions,
    fetchSummary,
    resolveAttribution,
  };
}

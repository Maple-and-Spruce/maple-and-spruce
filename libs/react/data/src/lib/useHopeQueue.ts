'use client';

import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  HopeQueueEntry,
  HopeQueueTotals,
  HopeSubmissionStatus,
  SaveHopeOrderInput,
} from '@maple/ts/domain';
import type {
  HopeOrderWithRoom,
  RecordHopeSubmissionsResponse,
} from '@maple/ts/firebase/api-types';
import { createClient, hopeApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { HOPE_QUEUE_KEY } from './hope-keys';
import { useLiveRequestState } from './use-request-state';

const api = createClient(hopeApi, callRoute);

export interface HopeQueueData {
  entries: HopeQueueEntry[];
  totals: HopeQueueTotals;
  orders: HopeOrderWithRoom[];
}

export interface UseHopeQueueOptions {
  studentId?: string;
  /** False loads nothing, for a student who is not on the scholarship. */
  enabled?: boolean;
}

/**
 * The Hope submission queue (legacy #799).
 *
 * `recording` is the set of lesson ids currently being written, so a bulk
 * action shows progress on exactly the rows it touches rather than freezing the
 * page (the pattern established in legacy #805).
 *
 * Read live, so lessons just marked invoiced cannot be picked again while the
 * queue reloads. Each write resolves once it has.
 */
export function useHopeQueue({ studentId, enabled = true }: UseHopeQueueOptions = {}) {
  const queryClient = useQueryClient();
  const [isSavingOrder, setIsSavingOrder] = useState(false);
  const [recording, setRecording] = useState<Set<string>>(new Set());
  const query = useQuery({
    queryKey: [...HOPE_QUEUE_KEY, { studentId }],
    queryFn: async (): Promise<HopeQueueData> => {
      const queue = await api.getHopeQueue(studentId ? { studentId } : {});
      return {
        entries: queue.entries ?? [],
        totals: queue.totals,
        orders: queue.orders ?? [],
      };
    },
    enabled,
    staleTime: 0,
  });

  const fetchQueue = useCallback(
    () => queryClient.invalidateQueries({ queryKey: HOPE_QUEUE_KEY }),
    [queryClient]
  );

  const recordSubmissions = useCallback(
    async (
      lessonIds: string[],
      status: HopeSubmissionStatus,
      extra: { emaReference?: string; rejectionReason?: string } = {}
    ): Promise<RecordHopeSubmissionsResponse> => {
      setRecording(new Set(lessonIds));
      try {
        const result = await api.recordHopeSubmissions({ lessonIds, status, ...extra });
        await fetchQueue();
        return result;
      } finally {
        setRecording(new Set());
      }
    },
    [fetchQueue]
  );

  /**
   * Record (or correct) an EMA order. Refetches the queue, because a new order
   * turns lessons that needed one into lessons ready to invoice.
   */
  const saveOrder = useCallback(
    async (input: SaveHopeOrderInput) => {
      setIsSavingOrder(true);
      try {
        const { order } = await api.saveHopeOrder(input);
        await fetchQueue();
        return order;
      } finally {
        setIsSavingOrder(false);
      }
    },
    [fetchQueue]
  );

  return {
    queueState: useLiveRequestState(query, 'Could not load the Hope queue'),
    fetchQueue,
    recordSubmissions,
    recording,
    saveOrder,
    isSavingOrder,
  };
}

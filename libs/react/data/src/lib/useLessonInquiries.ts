'use client';

import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LessonInquiry, LessonInquiryStatus } from '@maple/ts/domain';
import type {
  GetLessonInquiriesRequest,
  GetLessonInquiriesResponse,
  UpdateLessonInquiryStatusRequest,
  UpdateLessonInquiryStatusResponse,
} from '@maple/ts/firebase/api-types';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

/** Callables serialise Dates to ISO strings; bring them back. */
function hydrate(inquiry: LessonInquiry): LessonInquiry {
  return {
    ...inquiry,
    submittedAt: new Date(inquiry.submittedAt),
    createdAt: new Date(inquiry.createdAt),
    updatedAt: new Date(inquiry.updatedAt),
  };
}

/** Newest first — the queue is worked from the top. */
function byNewest(a: LessonInquiry, b: LessonInquiry): number {
  return b.submittedAt.getTime() - a.submittedAt.getTime();
}

const sortByNewest = (inquiries: LessonInquiry[]): LessonInquiry[] =>
  [...inquiries].sort(byNewest);

const INQUIRIES_KEY = ['lessonInquiries'];

export interface UseLessonInquiriesOptions {
  status?: LessonInquiryStatus;
}

/**
 * Lesson inquiries for the `/leads` queue (legacy #795).
 *
 * `updatingId` is per-record rather than a single page-wide boolean, so
 * advancing one lead does not freeze every other row. That is the same defect
 * legacy #805 is fixing on the lesson surfaces; no reason to reintroduce it here.
 */
export function useLessonInquiries({ status }: UseLessonInquiriesOptions = {}) {
  const queryClient = useQueryClient();
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: [...INQUIRIES_KEY, { status }],
    queryFn: async () => {
      const { inquiries } = await callRoute<
        GetLessonInquiriesRequest,
        GetLessonInquiriesResponse
      >('lessons', 'getLessonInquiries', status ? { status } : {});
      return (inquiries ?? []).map(hydrate);
    },
    select: sortByNewest,
    // People write in from the public site.
    staleTime: 0,
  });

  const updateStatus = useCallback(
    async (
      id: string,
      nextStatus: LessonInquiryStatus,
      extra: { studentId?: string; followUpNote?: string } = {}
    ): Promise<LessonInquiry> => {
      setUpdatingId(id);
      try {
        const result = await callRoute<
          UpdateLessonInquiryStatusRequest,
          UpdateLessonInquiryStatusResponse
        >('lessons', 'updateLessonInquiryStatus', { id, status: nextStatus, ...extra });
        const inquiry = hydrate(result.inquiry);
        const list = cachedList<LessonInquiry>(
          queryClient,
          [...INQUIRIES_KEY, { status }],
          INQUIRIES_KEY
        );
        // When the list is filtered to one status, a record that no longer
        // matches leaves the view rather than lingering as a stale row.
        if (status && inquiry.status !== status) list.remove(id);
        else list.replace(inquiry);
        return inquiry;
      } finally {
        setUpdatingId(null);
      }
    },
    [queryClient, status]
  );

  return {
    inquiriesState: useRequestState(query, 'Could not load lesson inquiries'),
    updateStatus,
    updatingId,
  };
}

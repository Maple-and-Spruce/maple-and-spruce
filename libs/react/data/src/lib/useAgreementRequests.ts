'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AgreementDeliveryMethod,
  AgreementRequest,
  AgreementRequestStatus,
} from '@maple/ts/domain';
import type {
  GetAgreementRequestsRequest,
  GetAgreementRequestsResponse,
  SendAgreementRequestRequest,
  SendAgreementRequestResponse,
  ResendAgreementRequestRequest,
  ResendAgreementRequestResponse,
} from '@maple/ts/firebase/api-types';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

export interface UseAgreementRequestsFilters {
  status?: AgreementRequestStatus;
  signerEmail?: string;
  /** Only the requests sent to this instructor (their contractor agreement). */
  instructorId?: string;
}

const REQUESTS_KEY = ['agreementRequests'];

/** Agreements sent out to sign, and the calls that send them. */
export function useAgreementRequests(filters?: UseAgreementRequestsFilters) {
  const status = filters?.status;
  const signerEmail = filters?.signerEmail;
  const instructorId = filters?.instructorId;

  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...REQUESTS_KEY, { status, signerEmail, instructorId }],
    queryFn: async () =>
      (
        await callRoute<GetAgreementRequestsRequest, GetAgreementRequestsResponse>(
          'agreements', 'getAgreementRequests', { status, signerEmail, instructorId }
        )
      ).requests,
    // People sign on the public page, at any time.
    staleTime: 0,
  });

  const writes = useMemo(() => {
    const list = cachedList<AgreementRequest>(
      queryClient,
      [...REQUESTS_KEY, { status, signerEmail, instructorId }],
      REQUESTS_KEY
    );
    return {
      sendRequest: async (input: {
        templateId: string;
        /** Required unless deliveryMethod is 'link'. */
        signerEmail?: string;
        signerName: string;
        signerPhone?: string;
        deliveryMethod: AgreementDeliveryMethod;
        classId?: string;
        studentId?: string;
        instructorId?: string;
      }): Promise<AgreementRequest> => {
        const { request } = await callRoute<
          SendAgreementRequestRequest,
          SendAgreementRequestResponse
        >('agreements', 'sendAgreementRequest', input);
        list.add(request);
        return request;
      },
      resendRequest: async (id: string): Promise<void> => {
        const { request } = await callRoute<
          ResendAgreementRequestRequest,
          ResendAgreementRequestResponse
        >('agreements', 'resendAgreementRequest', { id });
        list.replace(request);
      },
    };
  }, [queryClient, status, signerEmail, instructorId]);

  return { requestsState: useRequestState(query, 'Failed to fetch requests'), ...writes };
}

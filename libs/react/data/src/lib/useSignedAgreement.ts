'use client';

import { useCallback, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SignedAgreement } from '@maple/ts/domain';
import { createClient, agreementsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const api = createClient(agreementsApi, callRoute);

export interface SignedAgreementDetail {
  agreement: SignedAgreement;
  signatureImageUrl: string;
  guardianSignatureImageUrl?: string;
}

/** One signed agreement, loaded when someone opens it and dropped on close. */
export function useSignedAgreement() {
  const [id, setId] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['signedAgreement', id],
    queryFn: (): Promise<SignedAgreementDetail> => api.getSignedAgreement({ id: id ?? '' }),
    enabled: id !== null,
    // Not kept: it holds a person's signature, and the image links expire.
    staleTime: 0,
    gcTime: 0,
  });

  return {
    detailState: useRequestState(query, 'Failed to fetch signed agreement'),
    fetchSignedAgreement: setId as (id: string) => void,
    clearDetail: useCallback(() => setId(null), []),
  };
}

'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AgreementTemplate, AgreementTemplateStatus } from '@maple/ts/domain';
import type {
  GetAgreementTemplatesRequest,
  GetAgreementTemplatesResponse,
  CreateAgreementTemplateRequest,
  CreateAgreementTemplateResponse,
  UpdateAgreementTemplateRequest,
  UpdateAgreementTemplateResponse,
  DeleteAgreementTemplateRequest,
  DeleteAgreementTemplateResponse,
} from '@maple/ts/firebase/api-types';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

export interface UseAgreementTemplatesFilters {
  status?: AgreementTemplateStatus;
}

const TEMPLATES_KEY = ['agreementTemplates'];

/** Agreement templates and the calls that change them. */
export function useAgreementTemplates(filters?: UseAgreementTemplatesFilters) {
  const status = filters?.status;
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...TEMPLATES_KEY, { status }],
    queryFn: async () =>
      (
        await callRoute<GetAgreementTemplatesRequest, GetAgreementTemplatesResponse>(
          'agreements', 'getAgreementTemplates', { status }
        )
      ).templates,
  });

  const writes = useMemo(() => {
    const list = cachedList<AgreementTemplate>(
      queryClient,
      [...TEMPLATES_KEY, { status }],
      TEMPLATES_KEY
    );
    return {
      createTemplate: async (
        input: CreateAgreementTemplateRequest
      ): Promise<AgreementTemplate> => {
        const { template } = await callRoute<
          CreateAgreementTemplateRequest,
          CreateAgreementTemplateResponse
        >('agreements', 'createAgreementTemplate', input);
        list.add(template);
        return template;
      },
      updateTemplate: async (
        input: UpdateAgreementTemplateRequest
      ): Promise<AgreementTemplate> => {
        const { template } = await callRoute<
          UpdateAgreementTemplateRequest,
          UpdateAgreementTemplateResponse
        >('agreements', 'updateAgreementTemplate', input);
        list.replace(template);
        return template;
      },
      deleteTemplate: async (id: string): Promise<void> => {
        await callRoute<DeleteAgreementTemplateRequest, DeleteAgreementTemplateResponse>(
          'agreements', 'deleteAgreementTemplate', { id }
        );
        list.remove(id);
      },
    };
  }, [queryClient, status]);

  return { templatesState: useRequestState(query, 'Failed to fetch templates'), ...writes };
}

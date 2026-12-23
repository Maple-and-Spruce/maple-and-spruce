'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AgreementTemplate, AgreementTemplateStatus } from '@maple/ts/domain';
import type {
  CreateAgreementTemplateRequest,
  UpdateAgreementTemplateRequest,
} from '@maple/ts/firebase/api-types';
import { createClient, agreementsApi } from '@maple/ts/firebase/api-contract';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const api = createClient(agreementsApi, callRoute);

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
      (await api.getAgreementTemplates({ status })).templates,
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
        const { template } = await api.createAgreementTemplate(input);
        list.add(template);
        return template;
      },
      updateTemplate: async (
        input: UpdateAgreementTemplateRequest
      ): Promise<AgreementTemplate> => {
        const { template } = await api.updateAgreementTemplate(input);
        list.replace(template);
        return template;
      },
      deleteTemplate: async (id: string): Promise<void> => {
        await api.deleteAgreementTemplate({ id });
        list.remove(id);
      },
    };
  }, [queryClient, status]);

  return { templatesState: useRequestState(query, 'Failed to fetch templates'), ...writes };
}

'use client';

import { useQuery } from '@tanstack/react-query';
import { indexEtsyTemplates } from '@maple/ts/domain';
import { createClient, productsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const api = createClient(productsApi, callRoute);

/**
 * Every category and artist Etsy template, indexed by id (#383), so the
 * inventory pipeline can show each candidate's Etsy checklist.
 */
export function useEtsyTemplateIndex() {
  const query = useQuery({
    queryKey: ['etsyTemplates'],
    queryFn: async () => {
      const { categoryTemplates, artistTemplates } = await api.listEtsyTemplates({});
      return indexEtsyTemplates(categoryTemplates, artistTemplates);
    },
    // Edited on the category and artist forms, outside these hooks.
    staleTime: 0,
  });
  return { templatesState: useRequestState(query, 'Could not load the Etsy templates') };
}

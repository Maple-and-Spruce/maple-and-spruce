'use client';

import { useCallback, useEffect, useState } from 'react';
import { httpsCallableFromURL } from 'firebase/functions';
import {
  getMapleFunctions,
  routerCallableUrl,
} from '@maple/ts/firebase/firebase-config';
import {
  errorMessageFor,
  indexEtsyTemplates,
  type EtsyTemplateIndex,
  type RequestState,
} from '@maple/ts/domain';
import type {
  ListEtsyTemplatesRequest,
  ListEtsyTemplatesResponse,
} from '@maple/ts/firebase/api-types';

/**
 * Every category and artist Etsy template, indexed by id (#383), so the
 * inventory pipeline can show each candidate's Etsy checklist.
 */
export function useEtsyTemplateIndex() {
  const [templatesState, setTemplatesState] = useState<RequestState<EtsyTemplateIndex>>({
    status: 'idle',
  });

  const fetchTemplates = useCallback(async () => {
    setTemplatesState({ status: 'loading' });
    try {
      const list = httpsCallableFromURL<ListEtsyTemplatesRequest, ListEtsyTemplatesResponse>(
        getMapleFunctions(),
        routerCallableUrl('products', 'listEtsyTemplates')
      );
      const { data } = await list({});
      setTemplatesState({
        status: 'success',
        data: indexEtsyTemplates(data.categoryTemplates, data.artistTemplates),
      });
    } catch (error) {
      setTemplatesState({
        status: 'error',
        error: errorMessageFor(error, 'Could not load the Etsy templates'),
      });
    }
  }, []);

  useEffect(() => {
    fetchTemplates();
  }, [fetchTemplates]);

  return { templatesState, fetchTemplates };
}

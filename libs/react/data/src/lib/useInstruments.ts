'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InstrumentOption } from '@maple/ts/domain';
import type {
  GetInstrumentsRequest,
  GetInstrumentsResponse,
  SaveInstrumentsRequest,
  SaveInstrumentsResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const INSTRUMENTS_KEY = ['instruments'];

/** The instruments the studio teaches (#161), from the `settings` router. */
export function useInstruments() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: INSTRUMENTS_KEY,
    queryFn: async () =>
      (
        await callRoute<GetInstrumentsRequest, GetInstrumentsResponse>(
          'settings', 'getInstruments', {}
        )
      ).instruments,
  });

  const { mutateAsync: saveInstruments, isPending: isSaving } = useMutation({
    mutationFn: async (instruments: InstrumentOption[]): Promise<InstrumentOption[]> =>
      (
        await callRoute<SaveInstrumentsRequest, SaveInstrumentsResponse>(
          'settings', 'saveInstruments', { instruments }
        )
      ).instruments,
    onSuccess: (saved) => {
      queryClient.setQueryData(INSTRUMENTS_KEY, saved);
      void queryClient.invalidateQueries({ queryKey: INSTRUMENTS_KEY });
    },
  });

  return {
    instrumentsState: useRequestState(query, 'Could not load instruments'),
    isSaving,
    saveInstruments,
  };
}

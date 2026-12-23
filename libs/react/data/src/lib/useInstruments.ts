'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { InstrumentOption } from '@maple/ts/domain';
import { settingsApiClient as api } from './settings-api-client';
import { useRequestState } from './use-request-state';

const INSTRUMENTS_KEY = ['instruments'];

/** The instruments the studio teaches (#161), from the `settings` router. */
export function useInstruments() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: INSTRUMENTS_KEY,
    queryFn: async () => (await api.getInstruments({})).instruments,
  });

  const { mutateAsync: saveInstruments, isPending: isSaving } = useMutation({
    mutationFn: async (instruments: InstrumentOption[]): Promise<InstrumentOption[]> =>
      (await api.saveInstruments({ instruments })).instruments,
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

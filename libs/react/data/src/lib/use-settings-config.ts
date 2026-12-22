import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { callRoute } from './call-route';
import { useConfirmedRequestState } from './use-request-state';

/**
 * One document on the `settings` router: read it, and save changes to it.
 *
 * Confirmed: a settings form is filled from it, and saving a form that started
 * from an old copy would undo someone else's change.
 */
export function useSettingsConfig<Config, SaveRequest>(getRoute: string, saveRoute: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['settings', getRoute],
    queryFn: async () =>
      (await callRoute<Record<string, never>, { config: Config }>('settings', getRoute, {})).config,
    staleTime: 0,
  });

  /** Saves and returns what the server stored; throws on a refusal. */
  const save = useCallback(
    async (request: SaveRequest): Promise<Config> => {
      const { config } = await callRoute<SaveRequest, { config: Config }>(
        'settings', saveRoute, request
      );
      queryClient.setQueryData(['settings', getRoute], config);
      return config;
    },
    [queryClient, getRoute, saveRoute]
  );

  return { configState: useConfirmedRequestState(query, 'Failed to fetch config'), save };
}

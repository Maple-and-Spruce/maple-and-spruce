import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useConfirmedRequestState } from './use-request-state';

/**
 * One document on the `settings` router: read it, and save changes to it.
 *
 * Confirmed: a settings form is filled from it, and saving a form that started
 * from an old copy would undo someone else's change.
 */
export function useSettingsConfig<Config, SaveRequest>(
  name: string,
  read: (request: Record<string, never>) => Promise<{ config: Config }>,
  write: (request: SaveRequest) => Promise<{ config: Config }>
) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['settings', name],
    queryFn: async () => (await read({})).config,
    staleTime: 0,
  });

  /** Saves and returns what the server stored; throws on a refusal. */
  const save = useCallback(
    async (request: SaveRequest): Promise<Config> => {
      const { config } = await write(request);
      queryClient.setQueryData(['settings', name], config);
      return config;
    },
    [queryClient, name, write]
  );

  return { configState: useConfirmedRequestState(query, 'Failed to fetch config'), save };
}

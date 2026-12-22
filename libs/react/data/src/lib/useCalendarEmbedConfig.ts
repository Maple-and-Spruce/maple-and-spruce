'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CalendarEmbedConfig,
  UpdateCalendarEmbedSettingsInput,
  CreateCalendarEmbedSourceInput,
} from '@maple/ts/domain';
import type {
  GetCalendarEmbedConfigRequest,
  GetCalendarEmbedConfigResponse,
  UpdateCalendarEmbedConfigRequest,
  UpdateCalendarEmbedConfigResponse,
  AddCalendarEmbedSourceRequest,
  AddCalendarEmbedSourceResponse,
  RemoveCalendarEmbedSourceRequest,
  RemoveCalendarEmbedSourceResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const EMBED_CONFIG_KEY = ['calendarEmbedConfig'];

/** Settings for the public calendar embed. Each call answers with all of them. */
export function useCalendarEmbedConfig() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: EMBED_CONFIG_KEY,
    queryFn: async () =>
      (
        await callRoute<GetCalendarEmbedConfigRequest, GetCalendarEmbedConfigResponse>(
          'calendar', 'getCalendarEmbedConfig', {}
        )
      ).config,
  });

  const writes = useMemo(() => {
    const show = ({ config }: { config: CalendarEmbedConfig }): CalendarEmbedConfig => {
      queryClient.setQueryData(EMBED_CONFIG_KEY, config);
      return config;
    };
    return {
      updateSettings: async (input: UpdateCalendarEmbedSettingsInput) =>
        show(
          await callRoute<UpdateCalendarEmbedConfigRequest, UpdateCalendarEmbedConfigResponse>(
            'calendar', 'updateCalendarEmbedConfig', input
          )
        ),
      addSource: async (input: CreateCalendarEmbedSourceInput) =>
        show(
          await callRoute<AddCalendarEmbedSourceRequest, AddCalendarEmbedSourceResponse>(
            'calendar', 'addCalendarEmbedSource', input
          )
        ),
      removeSource: async (sourceId: string) =>
        show(
          await callRoute<RemoveCalendarEmbedSourceRequest, RemoveCalendarEmbedSourceResponse>(
            'calendar', 'removeCalendarEmbedSource', { sourceId }
          )
        ),
    };
  }, [queryClient]);

  return {
    configState: useRequestState(query, 'Failed to fetch calendar embed config'),
    ...writes,
  };
}

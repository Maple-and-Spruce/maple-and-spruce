'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { WorkShift, WorkShiftInput } from '@maple/ts/domain';
import type {
  GetWorkShiftSettingsResponse,
  SaveWorkShiftSettingsRequest,
} from '@maple/ts/firebase/api-types';
import { createClient, workShiftsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useConfirmedRequestState } from './use-request-state';

const api = createClient(workShiftsApi, callRoute);
const SHIFTS_KEY = ['workShifts', 'list'];
const SETTINGS_KEY = ['workShifts', 'settings'];

/** Staff hours for an admin to check and approve into Square. */
export function useWorkShifts() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: SHIFTS_KEY,
    queryFn: () => api.getWorkShifts({}),
    staleTime: 0,
  });

  const writes = useMemo(() => {
    // Reload after a refusal too: it usually means the shift changed.
    const thenReload = async <T>(call: Promise<T>): Promise<T> => {
      try {
        return await call;
      } finally {
        await queryClient.invalidateQueries({ queryKey: SHIFTS_KEY });
      }
    };
    return {
      saveShift: (shift: WorkShiftInput, id?: string) =>
        thenReload(api.saveWorkShift({ shift, ...(id ? { id } : {}) })),
      deleteShift: (id: string) => thenReload(api.deleteWorkShift({ id })),
      /** Makes the Square timecard. Safe to repeat. */
      approveShift: ({ id, updatedAt }: Pick<WorkShift, 'id' | 'updatedAt'>) =>
        thenReload(api.approveWorkShift({ id, updatedAt })),
    };
  }, [queryClient]);

  return { workShiftsState: useConfirmedRequestState(query, 'Could not load hours'), ...writes };
}

/** The `/hours` PIN, and where approved hours go in Square. */
export function useWorkShiftSettings() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: () => api.getWorkShiftSettings({}),
    staleTime: 0,
    // The form is filled from this; a refetch must not wipe what is typed.
    refetchOnWindowFocus: false,
  });
  const saveSettings = async (request: SaveWorkShiftSettingsRequest): Promise<void> => {
    const saved = await api.saveWorkShiftSettings(request);
    queryClient.setQueryData<GetWorkShiftSettingsResponse>(
      SETTINGS_KEY,
      (current) => current && { ...current, ...saved }
    );
  };
  return {
    settingsState: useConfirmedRequestState(query, 'Could not load staff hours settings'),
    saveSettings,
  };
}

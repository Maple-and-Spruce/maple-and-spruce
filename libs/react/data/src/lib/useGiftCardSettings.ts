'use client';

import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { GiftCardAmountSettings } from '@maple/ts/domain';
import type {
  GetGiftCardSettingsRequest,
  GetGiftCardSettingsResponse,
  UpdateGiftCardSettingsRequest,
  UpdateGiftCardSettingsResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useConfirmedRequestState } from './use-request-state';

const SETTINGS_KEY = ['giftCardSettings'];

/**
 * The dollar gift card amounts the website sells (#309), from the `settings`
 * router. Admin only.
 */
export function useGiftCardSettings() {
  const queryClient = useQueryClient();
  const [isSaving, setIsSaving] = useState(false);
  const query = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: async () =>
      (
        await callRoute<GetGiftCardSettingsRequest, GetGiftCardSettingsResponse>(
          'settings', 'getGiftCardSettings', {}
        )
      ).settings,
    staleTime: 0,
  });

  /** Saves and returns what the server stored; throws on a refusal. */
  const saveSettings = useCallback(
    async (settings: GiftCardAmountSettings): Promise<GiftCardAmountSettings> => {
      setIsSaving(true);
      try {
        const { settings: saved } = await callRoute<
          UpdateGiftCardSettingsRequest,
          UpdateGiftCardSettingsResponse
        >('settings', 'updateGiftCardSettings', settings);
        queryClient.setQueryData(SETTINGS_KEY, saved);
        return saved;
      } finally {
        setIsSaving(false);
      }
    },
    [queryClient]
  );

  return {
    // Confirmed: the form is filled from it, and these are the amounts sold.
    settingsState: useConfirmedRequestState(query, 'Could not load gift card amounts'),
    isSaving,
    saveSettings,
  };
}

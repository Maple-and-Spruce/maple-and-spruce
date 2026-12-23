'use client';

import { useCallback } from 'react';
import { settingsApiClient as api } from './settings-api-client';
import { useSettingsConfig } from './use-settings-config';

/**
 * Hook for the business Venmo handle config (legacy #631), shown on the admin
 * Settings page. Used to render the pay-by-Venmo QR on the teacher My Day page.
 * Served by the `settings` router (#156).
 */
export function useBusinessPaymentConfig() {
  const { configState, save } = useSettingsConfig(
    'businessPayment', api.getBusinessPaymentConfig, api.updateBusinessPaymentConfig
  );
  return {
    configState,
    saveVenmoHandle: useCallback((venmoHandle: string) => save({ venmoHandle }), [save]),
  };
}

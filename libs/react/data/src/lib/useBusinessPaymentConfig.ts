'use client';

import { useCallback } from 'react';
import type { BusinessPaymentConfig } from '@maple/ts/domain';
import type { UpdateBusinessPaymentConfigRequest } from '@maple/ts/firebase/api-types';
import { useSettingsConfig } from './use-settings-config';

/**
 * Hook for the business Venmo handle config (legacy #631), shown on the admin
 * Settings page. Used to render the pay-by-Venmo QR on the teacher My Day page.
 * Served by the `settings` router (#156).
 */
export function useBusinessPaymentConfig() {
  const { configState, save } = useSettingsConfig<BusinessPaymentConfig, UpdateBusinessPaymentConfigRequest>(
    'getBusinessPaymentConfig', 'updateBusinessPaymentConfig'
  );
  return {
    configState,
    saveVenmoHandle: useCallback((venmoHandle: string) => save({ venmoHandle }), [save]),
  };
}

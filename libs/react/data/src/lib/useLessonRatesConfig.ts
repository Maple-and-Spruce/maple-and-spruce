'use client';

import { useCallback } from 'react';
import type { LessonRateByLength, LessonRatesConfig } from '@maple/ts/domain';
import type { UpdateLessonRatesConfigRequest } from '@maple/ts/firebase/api-types';
import { useSettingsConfig } from './use-settings-config';

/**
 * Hook for the admin-configured default private-pay lesson rates (legacy #629), shown
 * on the Settings page. Per-student overrides live on the student record.
 * Served by the `settings` router (#156).
 */
export function useLessonRatesConfig() {
  const { configState, save } = useSettingsConfig<LessonRatesConfig, UpdateLessonRatesConfigRequest>(
    'getLessonRatesConfig', 'updateLessonRatesConfig'
  );
  return {
    configState,
    saveConfig: useCallback((rateByLength: LessonRateByLength) => save({ rateByLength }), [save]),
  };
}

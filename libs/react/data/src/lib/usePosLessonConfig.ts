'use client';

import { useCallback } from 'react';
import { settingsApiClient as api } from './settings-api-client';
import { useSettingsConfig } from './use-settings-config';

/**
 * Hook for the "POS lesson catalog items" config manager (legacy #628): which Square
 * catalog object ids count as lessons when rung up at the POS. Served by the
 * `settings` router (#156).
 */
export function usePosLessonConfig() {
  const { configState, save } = useSettingsConfig(
    'posLesson', api.getPosLessonConfig, api.updatePosLessonConfig
  );
  return {
    configState,
    saveConfig: useCallback((lessonCatalogObjectIds: string[]) => save({ lessonCatalogObjectIds }), [save]),
  };
}

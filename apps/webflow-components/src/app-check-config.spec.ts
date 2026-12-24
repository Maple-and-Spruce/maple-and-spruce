import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

vi.mock('firebase/app', () => ({ getApps: () => [], initializeApp: vi.fn() }));
vi.mock('firebase/app-check', () => ({
  initializeAppCheck: vi.fn(),
  ReCaptchaEnterpriseProvider: class {},
  CustomProvider: class {},
}));
vi.mock('firebase/functions', () => ({
  getFunctions: vi.fn(),
  connectFunctionsEmulator: vi.fn(),
}));

import {
  APP_CHECK_ENFORCED,
  RECAPTCHA_ENTERPRISE_SITE_KEY,
} from './firebase-init';

/**
 * Enforcing App Check (ADR-037) while the widgets have no site key would
 * answer 401 to every widget call in that project. So an env file may only
 * say `enforce` once its project's key is configured in `firebase-init.ts`.
 */
function appCheckMode(envFile: string): string | undefined {
  // Vitest runs from the repo root.
  const text = readFileSync(resolve(process.cwd(), envFile), 'utf8');
  return /^APP_CHECK_MODE=(.*)$/m.exec(text)?.[1]?.trim().toLowerCase();
}

describe('App Check configuration', () => {
  it.each([
    ['.env.prod', 'prod'],
    ['.env.dev', 'dev'],
  ] as const)(
    '%s enforces only once the %s site key is set',
    (envFile, project) => {
      if (appCheckMode(envFile) === 'enforce') {
        expect(RECAPTCHA_ENTERPRISE_SITE_KEY[project]).not.toBe('');
      }
    },
  );

  // The widget steers buyers to the hosted checkout only where a missing
  // token is refused. Out of step, it either sends dev's E2E to the hosted
  // page (every card test fails) or leaves prod buyers to be refused at pay.
  it.each([
    ['.env.prod', 'prod'],
    ['.env.dev', 'dev'],
  ] as const)('the widget knows whether %s enforces', (envFile, project) => {
    expect(APP_CHECK_ENFORCED[project]).toBe(
      appCheckMode(envFile) === 'enforce',
    );
  });
});

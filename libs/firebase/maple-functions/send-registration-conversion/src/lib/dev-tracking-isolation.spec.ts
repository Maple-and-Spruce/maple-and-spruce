import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * Dev runs the registration E2E suite on every merge, and each paid test
 * registration sends a GA4 and a Meta `purchase`. Pointed at the real
 * destinations, those count as sales. The params default to the real ids, so a
 * missing line in `.env.dev` is as wrong as a copied one.
 */
function envValue(envFile: string, key: string): string | undefined {
  // Vitest runs from the repo root.
  const text = readFileSync(resolve(process.cwd(), envFile), 'utf8');
  return new RegExp(`^${key}=(.+)$`, 'm').exec(text)?.[1]?.trim();
}

describe('dev tracking destinations', () => {
  it.each([
    ['GA4_MEASUREMENT_ID', 'G-TY0E9X31V6'],
    ['META_PIXEL_ID', '1625932185289127'],
    ['META_PIXEL_ID_MUSIC_TOGETHER', '1562555242035326'],
  ])('%s is real in prod and not in dev', (key, real) => {
    expect(envValue('.env.prod', key)).toBe(real);
    expect(envValue('.env.dev', key)).toBeTruthy();
    expect(envValue('.env.dev', key)).not.toBe(real);
  });
});

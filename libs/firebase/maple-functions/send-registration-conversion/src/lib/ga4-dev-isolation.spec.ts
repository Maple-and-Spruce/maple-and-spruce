import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

/**
 * Dev runs the registration E2E suite on every merge, and each paid test
 * registration sends a GA4 `purchase`. Pointed at the real stream, those
 * counted as sales. The params default to the real id, so a missing line in
 * `.env.dev` is as wrong as a copied one.
 */
function measurementId(envFile: string): string | undefined {
  // Vitest runs from the repo root.
  const text = readFileSync(resolve(process.cwd(), envFile), 'utf8');
  return /^GA4_MEASUREMENT_ID=(.+)$/m.exec(text)?.[1]?.trim();
}

describe('GA4 destination', () => {
  it('keeps dev events out of the production GA4 stream', () => {
    expect(measurementId('.env.prod')).toBe('G-TY0E9X31V6');
    expect(measurementId('.env.dev')).toBeTruthy();
    expect(measurementId('.env.dev')).not.toBe(measurementId('.env.prod'));
  });
});

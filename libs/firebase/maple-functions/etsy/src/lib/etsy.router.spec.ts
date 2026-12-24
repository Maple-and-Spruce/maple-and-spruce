import { describe, expect, it, vi } from 'vitest';

vi.mock('@maple/firebase/database', () => ({}));
vi.mock('@maple/firebase/etsy', () => ({}));
vi.mock('@maple/firebase/functions', () => {
  // Each route records the roles and credentials it asked for.
  const builder = (seen: { roles?: unknown; secrets: string[] }) => ({
    requiringRole: (roles: unknown) => builder({ ...seen, roles }),
    usingSecrets: (...secrets: string[]) => builder({ ...seen, secrets }),
    usingStrings: () => builder(seen),
    asRoute: () => seen,
  });
  return {
    Functions: {
      endpoint: builder({ secrets: [] }),
      router: (_api: unknown, routes: unknown) => routes,
    },
    Role: { Admin: 'admin' },
  };
});

import { etsyApi } from '@maple/ts/firebase/api-contract';
import { etsy } from './etsy.router';

const routes = etsy as unknown as Record<string, { roles: unknown; secrets: string[] }>;

describe('etsy router', () => {
  it.each(Object.keys(etsyApi.routes))('%s is admin only', (name) => {
    expect(routes[name].roles).toBe('admin');
  });

  it('reads the Etsy credentials wherever it calls Etsy', () => {
    const without = Object.keys(routes).filter((name) => routes[name].secrets.length === 0);
    expect(without).toEqual(['getEtsyConnectionStatus']);
  });
});

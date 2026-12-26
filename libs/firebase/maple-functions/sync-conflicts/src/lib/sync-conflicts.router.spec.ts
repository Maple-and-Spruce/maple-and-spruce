import { describe, expect, it, vi } from 'vitest';

vi.mock('@maple/firebase/database', () => ({}));
vi.mock('@maple/firebase/etsy', () => ({}));
vi.mock('@maple/firebase/square', () => ({
  SQUARE_SECRET_NAMES: ['SQUARE_TOKEN'],
  SQUARE_STRING_NAMES: ['SQUARE_ENV'],
}));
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
      router: (_api: unknown, routes: unknown, runtime: unknown) => ({ routes, runtime }),
    },
    Role: { Admin: 'admin' },
  };
});

import { syncConflictsApi } from '@maple/ts/firebase/api-contract';
import { syncConflicts } from './sync-conflicts.router';

const { routes, runtime } = syncConflicts as unknown as {
  routes: Record<string, { roles: unknown; secrets: string[] }>;
  runtime: unknown;
};

describe('syncConflicts router', () => {
  it.each(Object.keys(syncConflictsApi.routes))('%s is admin only', (name) => {
    expect(routes[name].roles).toBe('admin');
  });

  it('gives Square and Etsy credentials to the two routes that call them', () => {
    const both = ['SQUARE_TOKEN', 'ETSY_API_KEY', 'ETSY_SHARED_SECRET'];
    expect(routes['detectSyncConflicts'].secrets).toEqual(both);
    expect(routes['resolveSyncConflict'].secrets).toEqual(both);
    expect(routes['getSyncConflicts'].secrets).toEqual([]);
    expect(routes['getSyncConflictSummary'].secrets).toEqual([]);
  });

  it('keeps the memory detecting needs', () => {
    expect(runtime).toEqual({ memory: '512MiB', concurrency: 10 });
  });
});

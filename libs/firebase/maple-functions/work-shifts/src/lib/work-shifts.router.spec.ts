import { describe, expect, it, vi } from 'vitest';

/** The gates: which routes are public, and which need an admin. */
const state = vi.hoisted(() => ({ options: undefined as unknown }));

vi.mock('@maple/firebase/functions', () => {
  function builder() {
    const route: Record<string, unknown> = {};
    const chain = {
      withAppCheck: (mode: string) => ((route['appCheck'] = mode), chain),
      throttling: (scope: string) => ((route['scope'] = scope), chain),
      requiringRole: (role: string) => ((route['role'] = role), chain),
      usingSecrets: (...names: string[]) => ((route['secrets'] = names), chain),
      usingStrings: () => chain,
      asRoute: () => route,
    };
    return chain;
  }
  return {
    Functions: {
      get endpoint() {
        return builder();
      },
      router: (_api: unknown, routes: unknown, options: unknown) => {
        state.options = options;
        return routes;
      },
    },
    Role: { Admin: 'admin' },
    codeLookupThrottles: () => [],
  };
});
vi.mock('@maple/firebase/square', () => ({
  SQUARE_SECRET_NAMES: ['SQUARE_ACCESS_TOKEN'],
  SQUARE_STRING_NAMES: [],
}));
vi.mock('./work-shifts.handlers', () => ({
  approveWorkShift: vi.fn(),
  deleteMyWorkShift: vi.fn(),
  deleteWorkShift: vi.fn(),
  getMyWorkShifts: vi.fn(),
  getWorkShifts: vi.fn(),
  getWorkShiftSettings: vi.fn(),
  saveMyWorkShift: vi.fn(),
  saveWorkShift: vi.fn(),
  saveWorkShiftSettings: vi.fn(),
}));

import { workShifts } from './work-shifts.router';

const routes = workShifts as unknown as Record<string, Record<string, unknown>>;
const PUBLIC = ['getMyWorkShifts', 'saveMyWorkShift', 'deleteMyWorkShift'];

describe('workShifts router', () => {
  it.each(PUBLIC)('%s is public and throttled, with no Square access', (name) => {
    expect(routes[name]).toEqual({ appCheck: 'monitor', scope: name });
  });

  it('has room for the Square bundle and PIN hashing', () => {
    expect(state.options).toEqual({ memory: '512MiB', concurrency: 10 });
  });

  it('needs an admin for everything else', () => {
    const rest = Object.keys(routes).filter((name) => !PUBLIC.includes(name));
    expect(rest).toHaveLength(6);
    for (const name of rest) expect(routes[name]['role']).toBe('admin');
  });
});

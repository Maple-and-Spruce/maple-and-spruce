import { describe, expect, it, vi } from 'vitest';

vi.mock('@maple/firebase/database', () => ({}));
vi.mock('@maple/firebase/functions', () => {
  // Each route records what its builder chain asked for.
  const step = (declared: Record<string, unknown>) => ({
    requiringRole: (role: unknown) => step({ ...declared, role }),
    asRoute: ({ name }: { name: string }) => ({ ...declared, handler: name }),
  });
  return {
    Functions: { endpoint: step({}), router: (_api: unknown, routes: unknown) => routes },
    Role: { Admin: 'admin', Clerk: 'clerk' },
  };
});

import { registrationsApi } from '@maple/ts/firebase/api-contract';
import { registrations } from './registrations.router';

describe('registrations router', () => {
  it('is for admins and clerks', () => {
    const role = ['admin', 'clerk'];
    expect(registrations).toEqual({
      getRegistrations: { handler: 'getRegistrations', role },
      getRegistration: { handler: 'getRegistration', role },
      updateRegistration: { handler: 'updateRegistration', role },
      getRegistrationMoveTargets: { handler: 'getRegistrationMoveTargets', role },
      moveRegistration: { handler: 'moveRegistration', role },
    });
    expect(Object.keys(registrations).sort()).toEqual(
      Object.keys(registrationsApi.routes).sort()
    );
  });
});

import { describe, expect, it, vi } from 'vitest';

vi.mock('@maple/firebase/database', () => ({}));
vi.mock('@maple/firebase/square', () => ({
  Square: class {},
  SQUARE_SECRET_NAMES: ['SQUARE_ACCESS_TOKEN'],
  SQUARE_STRING_NAMES: ['SQUARE_ENV'],
}));
vi.mock('@maple/firebase/maple-functions/request-registration-cancellation', () => ({}));
vi.mock('@maple/firebase/functions', () => {
  // Each route records what its builder chain asked for.
  const step = (declared: Record<string, unknown>) => ({
    withAppCheck: (appCheck: string) => step({ ...declared, appCheck }),
    throttling: (scope: string, rules: unknown) =>
      step({ ...declared, throttle: { scope, rules } }),
    requiringRole: (role: unknown) => step({ ...declared, role }),
    usingSecrets: (...secrets: string[]) => step({ ...declared, secrets }),
    usingStrings: (...strings: string[]) => step({ ...declared, strings }),
    asRoute: ({ name }: { name: string }) => ({ ...declared, handler: name }),
  });
  return {
    Functions: { endpoint: step({}), router: (_api: unknown, routes: unknown) => routes },
    paymentThrottles: (field: string) => ['ip', field],
    Role: { Admin: 'admin', Clerk: 'clerk' },
  };
});

import { registrationPayments } from './registration-payments.router';

describe('registrationPayments router', () => {
  it('lets admins and clerks refund, with the Square credentials', () => {
    expect(registrationPayments).toMatchObject({
      cancelRegistration: {
        handler: 'cancelRegistration',
        role: ['admin', 'clerk'],
        secrets: ['SQUARE_ACCESS_TOKEN'],
        strings: ['SQUARE_ENV'],
      },
    });
  });

  it('lets a customer cancel without a login, behind App Check and throttles', () => {
    const route = (registrationPayments as unknown as Record<string, unknown>)[
      'cancelOwnRegistration'
    ];
    expect(route).toEqual({
      handler: 'cancelOwnRegistration',
      appCheck: 'enforce',
      throttle: { scope: 'cancelOwnRegistration', rules: ['ip', 'email'] },
      secrets: ['SQUARE_ACCESS_TOKEN'],
      strings: ['SQUARE_ENV', 'ADMIN_ALERT_EMAIL', 'ADMIN_PORTAL_URL'],
    });
  });
});

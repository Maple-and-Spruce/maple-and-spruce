import { describe, expect, it, vi } from 'vitest';

vi.mock('@maple/firebase/database', () => ({}));
vi.mock('@maple/firebase/square', () => ({
  Square: class {},
  SQUARE_SECRET_NAMES: ['SQUARE_ACCESS_TOKEN'],
  SQUARE_STRING_NAMES: ['SQUARE_ENV'],
}));
vi.mock('@maple/firebase/functions', () => {
  // Each route records what its builder chain asked for.
  const step = (declared: Record<string, unknown>) => ({
    requiringRole: (role: unknown) => step({ ...declared, role }),
    withAppCheck: (appCheck: unknown) => step({ ...declared, appCheck }),
    throttling: (scope: string, limits: unknown) =>
      step({ ...declared, throttle: [scope, limits] }),
    usingSecrets: (...secrets: string[]) => step({ ...declared, secrets }),
    usingStrings: (...strings: string[]) => step({ ...declared, strings }),
    asRoute: ({ name }: { name: string }) => ({ ...declared, handler: name }),
  });
  return {
    Functions: { endpoint: step({}), router: (_api: unknown, routes: unknown) => routes },
    Role: { Admin: 'admin' },
    paymentThrottles: (field: string) => `payments by ${field}`,
  };
});

import { craftClubSubscriptionsApi } from '@maple/ts/firebase/api-contract';
import { craftClubSubscriptions } from './craft-club-subscriptions.router';

const square = { secrets: ['SQUARE_ACCESS_TOKEN'], strings: ['SQUARE_ENV'] };

describe('craftClubSubscriptions router', () => {
  it('keeps the studio actions to admins, and limits whoever sends a card', () => {
    expect(craftClubSubscriptions).toEqual({
      createCraftClubSubscription: {
        ...square,
        handler: 'createCraftClubSubscription',
        appCheck: 'enforce',
        throttle: ['createCraftClubSubscription', 'payments by email'],
        strings: ['SQUARE_ENV', 'CRAFT_CLUB_PLAN_VARIATION_ID'],
      },
      updateCraftClubPaymentMethod: {
        ...square,
        handler: 'updateCraftClubPaymentMethod',
        appCheck: 'enforce',
        throttle: ['updateCraftClubPaymentMethod', 'payments by sessionToken'],
      },
      // Needs a session from an emailed link, which the handler checks.
      cancelCraftClubSubscription: { ...square, handler: 'cancelCraftClubSubscription' },
      adminPauseCraftClubSubscription: {
        ...square,
        handler: 'adminPauseCraftClubSubscription',
        role: 'admin',
      },
      adminResumeCraftClubSubscription: {
        ...square,
        handler: 'adminResumeCraftClubSubscription',
        role: 'admin',
      },
      adminCancelCraftClubSubscription: {
        ...square,
        handler: 'adminCancelCraftClubSubscription',
        role: 'admin',
      },
    });
    expect(Object.keys(craftClubSubscriptions).sort()).toEqual(
      Object.keys(craftClubSubscriptionsApi.routes).sort()
    );
  });
});

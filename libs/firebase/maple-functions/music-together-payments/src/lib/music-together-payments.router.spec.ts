import { describe, expect, it, vi } from 'vitest';

vi.mock('@maple/firebase/database', () => ({}));
vi.mock('@maple/firebase/square', () => ({
  Square: class {},
  MT_SQUARE_KEYS: {},
  MT_SQUARE_SECRET_NAMES: ['MT_SQUARE_ACCESS_TOKEN'],
  MT_SQUARE_STRING_NAMES: ['MT_SQUARE_ENV'],
}));
vi.mock('@maple/firebase/functions', () => {
  // Each route records what its builder chain asked for.
  const step = (declared: Record<string, unknown>) => ({
    requiringRole: (role: unknown) => step({ ...declared, role }),
    usingSecrets: (...secrets: string[]) => step({ ...declared, secrets }),
    usingStrings: (...strings: string[]) => step({ ...declared, strings }),
    asRoute: ({ name }: { name: string }) => ({ ...declared, handler: name }),
  });
  return {
    Functions: { endpoint: step({}), router: (_api: unknown, routes: unknown) => routes },
    Role: { Admin: 'admin', MtTeacher: 'mt-teacher' },
  };
});

import { musicTogetherPayments } from './music-together-payments.router';

describe('musicTogetherPayments router', () => {
  it("refunds with Music Together's Square credentials only", () => {
    expect(musicTogetherPayments).toEqual({
      cancelMusicTogetherRegistration: {
        handler: 'cancelMusicTogetherRegistration',
        role: ['admin', 'mt-teacher'],
        secrets: ['MT_SQUARE_ACCESS_TOKEN'],
        strings: ['MT_SQUARE_ENV'],
      },
    });
  });
});

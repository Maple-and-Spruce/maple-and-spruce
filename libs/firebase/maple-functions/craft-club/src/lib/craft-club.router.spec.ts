import { describe, expect, it, vi } from 'vitest';

vi.mock('@maple/firebase/database', () => ({}));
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
    codeLookupThrottles: () => 'code lookups',
    emailLinkThrottles: () => 'emailed links',
  };
});

import { craftClubApi } from '@maple/ts/firebase/api-contract';
import { craftClub } from './craft-club.router';

describe('craftClub router', () => {
  it('keeps members to admins, and limits what the public can do', () => {
    expect(craftClub).toEqual({
      getCraftClubMembers: { handler: 'getCraftClubMembers', role: 'admin' },
      approveCraftClubMember: { handler: 'approveCraftClubMember', role: 'admin' },
      updateCraftClubMember: { handler: 'updateCraftClubMember', role: 'admin' },
      checkCraftClubEligibility: {
        handler: 'checkCraftClubEligibility',
        appCheck: 'monitor',
        throttle: ['checkCraftClubEligibility', 'code lookups'],
      },
      requestCraftClubAccess: {
        handler: 'requestCraftClubAccess',
        appCheck: 'enforce',
        throttle: ['requestCraftClubAccess', 'emailed links'],
      },
      requestCraftClubManageLink: {
        handler: 'requestCraftClubManageLink',
        appCheck: 'enforce',
        throttle: ['requestCraftClubManageLink', 'emailed links'],
        strings: ['CRAFT_CLUB_MANAGE_URL'],
      },
      // The secret from the emailed link, or the session it gave, is the gate.
      startCraftClubSession: { handler: 'startCraftClubSession' },
      getCraftClubSubscription: { handler: 'getCraftClubSubscription' },
    });
    expect(Object.keys(craftClub).sort()).toEqual(Object.keys(craftClubApi.routes).sort());
  });
});

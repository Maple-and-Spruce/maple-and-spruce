import { describe, it, expect, vi, afterEach } from 'vitest';

/**
 * The publicSite router's wiring. Every route here is reachable by anyone on
 * the internet, so the spec pins that none of them asks for a role or a
 * secret, and that the one warm instance — the reason this router exists — is
 * set in prod and nowhere else.
 */

vi.mock('@maple/firebase/functions', () => {
  // A fresh builder per route that records what the chain asked for.
  function builder() {
    const route = {
      roles: undefined as unknown,
      secrets: [] as string[],
      strings: [] as string[],
      appCheck: undefined as string | undefined,
      throttle: undefined as unknown,
    };
    const chain = {
      requiringRole: (roles: unknown) => {
        route.roles = roles;
        return chain;
      },
      usingSecrets: (...names: string[]) => {
        route.secrets.push(...names);
        return chain;
      },
      usingStrings: (...names: string[]) => {
        route.strings.push(...names);
        return chain;
      },
      withAppCheck: (mode: string) => {
        route.appCheck = mode;
        return chain;
      },
      throttling: (scope: string, rules: unknown) => {
        route.throttle = { scope, rules };
        return chain;
      },
      asRoute: (handler: unknown) => ({ ...route, handler }),
    };
    return chain;
  }
  return {
    Functions: {
      get endpoint() {
        return builder();
      },
      router: (name: string, routes: unknown, runtime: unknown) => ({
        name,
        routes,
        runtime,
      }),
    },
    codeLookupThrottles: (field?: string) => [field ? `per-ip:${field}` : 'per-ip'],
  };
});

vi.mock('@maple/firebase/square', () => ({
  SQUARE_STRING_NAMES: ['SQUARE_LOCATION_ID', 'SQUARE_ENVIRONMENT'],
}));

vi.mock('./calculate-registration-cost', () => ({
  calculateRegistrationCost: vi.fn(),
}));
vi.mock('./get-public-class', () => ({ getPublicClass: vi.fn() }));
vi.mock('./get-gift-card-options', () => ({ getGiftCardOptions: vi.fn() }));
vi.mock('./get-gift-seat', () => ({ getGiftSeat: vi.fn() }));
vi.mock('./get-public-music-together-demos', () => ({
  getPublicMusicTogetherDemos: vi.fn(),
}));
vi.mock('./get-public-music-together-section', () => ({
  getPublicMusicTogetherSection: vi.fn(),
}));
vi.mock('./get-public-music-together-sections', () => ({
  getPublicMusicTogetherSections: vi.fn(),
}));
vi.mock('./get-registration-status', () => ({
  getRegistrationStatus: vi.fn(),
}));
vi.mock('./get-required-agreements-for-class', () => ({
  getRequiredAgreementsForClass: vi.fn(),
}));
vi.mock('./lookup-discount', () => ({ lookupDiscount: vi.fn() }));
vi.mock('@maple/firebase/maple-functions/request-registration-cancellation', () => ({
  lookupRegistrationForCancellation: vi.fn(),
}));

import { publicSite } from './public-site.router';
import { calculateRegistrationCost } from './calculate-registration-cost';
import { getGiftCardOptions } from './get-gift-card-options';
import { getGiftSeat } from './get-gift-seat';
import { getPublicClass } from './get-public-class';
import { getPublicMusicTogetherDemos } from './get-public-music-together-demos';
import { getPublicMusicTogetherSection } from './get-public-music-together-section';
import { getPublicMusicTogetherSections } from './get-public-music-together-sections';
import { getRegistrationStatus } from './get-registration-status';
import { getRequiredAgreementsForClass } from './get-required-agreements-for-class';
import { lookupDiscount } from './lookup-discount';
import { lookupRegistrationForCancellation } from '@maple/firebase/maple-functions/request-registration-cancellation';

type Route = {
  roles: unknown;
  secrets: string[];
  strings: string[];
  appCheck?: string;
  throttle?: unknown;
  handler: unknown;
};
type Router = {
  name: string;
  routes: Record<string, Route>;
  runtime: { minInstances?: number; concurrency?: number };
};
const router = publicSite as unknown as Router;

const handlers: Record<string, unknown> = {
  calculateRegistrationCost,
  getGiftCardOptions,
  getGiftSeat,
  getPublicClass,
  getPublicMusicTogetherDemos,
  getPublicMusicTogetherSection,
  getPublicMusicTogetherSections,
  getRegistrationStatus,
  getRequiredAgreementsForClass,
  lookupDiscount,
  lookupRegistrationForCancellation,
};

describe('publicSite router', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('is deployed as publicSite with exactly these ten routes', () => {
    expect(router.name).toBe('publicSite');
    expect(Object.keys(router.routes).sort()).toEqual(
      Object.keys(handlers).sort(),
    );
  });

  it.each(Object.keys(handlers))('%s: public, and holds no secret', (name) => {
    expect(router.routes[name].roles).toBeUndefined();
    expect(router.routes[name].secrets).toEqual([]);
  });

  it('gives the Square location strings to calculateRegistrationCost only', () => {
    for (const [name, route] of Object.entries(router.routes)) {
      expect(route.strings, name).toEqual(
        name === 'calculateRegistrationCost'
          ? ['SQUARE_LOCATION_ID', 'SQUARE_ENVIRONMENT']
          : [],
      );
    }
  });

  it('verifies App Check and throttles per IP on the guessable lookups only', () => {
    const guarded = ['lookupDiscount', 'lookupRegistrationForCancellation'];
    for (const [name, route] of Object.entries(router.routes)) {
      if (guarded.includes(name)) {
        expect(route.appCheck, name).toBe('enforce');
        expect(route.throttle, name).toEqual({
          scope: name,
          rules: ['per-ip'],
        });
      } else if (name === 'getGiftSeat') {
        // Opened on the admin app, which has no App Check to enforce.
        expect(route.appCheck, name).toBe('monitor');
        expect(route.throttle, name).toEqual({ scope: name, rules: ['per-ip'] });
      } else {
        expect(route.appCheck, name).toBeUndefined();
        if (name === 'calculateRegistrationCost') continue;
        expect(route.throttle, name).toBeUndefined();
      }
    }
  });

  it('throttles pricing only when it carries a discount code', () => {
    expect(router.routes['calculateRegistrationCost'].throttle).toEqual({
      scope: 'calculateRegistrationCost',
      rules: ['per-ip:discountCode'],
    });
  });

  it('serves each route from its own handler', () => {
    for (const [name, route] of Object.entries(router.routes)) {
      expect(route.handler, name).toBe(handlers[name]);
    }
  });

  it('runs cold outside prod, at concurrency 80', () => {
    expect(router.runtime).toEqual({ minInstances: 0, concurrency: 80 });
  });

  it('keeps exactly one instance warm in prod', async () => {
    vi.stubEnv('GCLOUD_PROJECT', 'maple-and-spruce');
    vi.resetModules();
    const { publicSite: prod } = await import('./public-site.router');
    expect((prod as unknown as Router).runtime).toEqual({
      minInstances: 1,
      concurrency: 80,
    });
  });
});

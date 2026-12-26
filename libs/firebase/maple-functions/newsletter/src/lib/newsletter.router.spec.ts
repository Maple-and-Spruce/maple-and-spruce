import { describe, expect, it, vi } from 'vitest';

/** What each public route asks for; both are reachable by anyone. */
vi.mock('firebase-functions/params', () => ({
  defineString: (_name: string, options?: { default?: string }) => ({
    value: () => options?.default ?? '',
  }),
}));
vi.mock('@maple/firebase/functions', () => {
  const builder = () => {
    const route: Record<string, unknown> = { secrets: [] };
    const chain = {
      requiringRole: (roles: unknown) => ((route['roles'] = roles), chain),
      withAppCheck: (mode: string) => ((route['appCheck'] = mode), chain),
      throttling: (scope: string, rules: unknown) => (
        (route['throttle'] = { scope, rules }), chain
      ),
      usingSecrets: (...names: string[]) => ((route['secrets'] = names), chain),
      usingStrings: () => chain,
      asRoute: (handler: unknown) => ({ ...route, handler }),
    };
    return chain;
  };
  return {
    Functions: {
      get endpoint() {
        return builder();
      },
      router: (name: string, routes: unknown, runtime: unknown) => ({ name, routes, runtime }),
    },
    emailLinkThrottles: (field: string) => ['per-ip', field],
  };
});
const { joinNewsletter, getRecentNews } = vi.hoisted(() => ({
  joinNewsletter: vi.fn(async () => ({ ok: true, eventId: 'e' })),
  getRecentNews: vi.fn(async () => []),
}));
vi.mock('./join-newsletter', () => ({ joinNewsletter }));
vi.mock('./get-recent-news', () => ({ getRecentNews }));

import { newsletter } from './newsletter.router';

type Handler = (...args: unknown[]) => Promise<unknown>;
const router = newsletter as unknown as {
  name: string;
  routes: Record<string, Record<string, unknown> & { handler: Handler }>;
};
const strings = { MAILERLITE_BASE_URL: 'https://ml.test' };

describe('newsletter router', () => {
  it('has exactly these two public routes', () => {
    expect(router.name).toBe('newsletter');
    expect(Object.keys(router.routes)).toEqual(['joinNewsletter', 'getRecentNews']);
    for (const route of Object.values(router.routes)) {
      expect(route['roles']).toBeUndefined();
    }
  });

  it('throttles sign-ups per visitor and per address, without needing App Check', () => {
    expect(router.routes['joinNewsletter']).toMatchObject({
      appCheck: 'monitor',
      throttle: { scope: 'joinNewsletter', rules: ['per-ip', 'email'] },
    });
  });

  it('gives the news list the MailerLite key only', async () => {
    expect(router.routes['getRecentNews']['secrets']).toEqual(['MAILERLITE_API_KEY']);
    const answer = await router.routes['getRecentNews'].handler(
      {}, {}, { MAILERLITE_API_KEY: 'k' }, strings,
    );
    expect(answer).toEqual({ items: [] });
    expect(getRecentNews).toHaveBeenCalledWith({ baseUrl: 'https://ml.test', apiKey: 'k' });
  });

  it('takes the visitor from the request, never from what they sent', async () => {
    const data = { email: 'robin@example.com', ip: 'forged' };
    await router.routes['joinNewsletter'].handler(
      data,
      { ip: '203.0.113.7', userAgent: 'UA', uid: undefined },
      { MAILERLITE_API_KEY: 'k', META_CAPI_TOKEN: 't' },
      strings,
    );
    expect(joinNewsletter).toHaveBeenCalledWith(
      data,
      { ip: '203.0.113.7', userAgent: 'UA' },
      {
        mailerLite: { baseUrl: 'https://ml.test', apiKey: 'k' },
        meta: expect.objectContaining({ pixelId: '1625932185289127', accessToken: 't' }),
      },
    );
  });
});

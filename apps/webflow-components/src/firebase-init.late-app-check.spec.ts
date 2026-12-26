// @vitest-environment jsdom
/**
 * With the real Firebase SDK: a widget reads before App Check starts, and the
 * payment calls it makes afterwards must still carry a token. Prod refuses
 * them without one, so an SDK that stopped noticing a late start would break
 * every payment.
 */
import { it, expect, vi, afterEach } from 'vitest';
import { httpsCallable } from 'firebase/functions';
import {
  getWidgetFunctions,
  routeCallable,
  startAppCheck,
} from './firebase-init';

afterEach(() => vi.unstubAllGlobals());

it('reads without a token, then pays with one', async () => {
  const tokens: Array<[string, string | null]> = [];
  vi.stubGlobal('__MAPLE_APP_CHECK_TEST_TOKEN__', 'test-token');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      const name = String(url).split('/').pop() ?? '';
      tokens.push([name, new Headers(init?.headers).get('X-Firebase-AppCheck')]);
      return new Response(JSON.stringify({ data: {} }), { status: 200 });
    })
  );

  const functions = getWidgetFunctions('dev', { appCheck: 'later' });
  await routeCallable(functions, 'publicSite', 'getPublicClass')({});
  startAppCheck('dev');
  await httpsCallable(functions, 'createRegistration')({});

  expect(tokens).toEqual([
    ['getPublicClass', null],
    ['createRegistration', 'test-token'],
  ]);
});

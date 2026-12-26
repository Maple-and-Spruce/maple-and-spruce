import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  apps: [] as unknown[],
  initializeApp: vi.fn(),
  initializeAppCheck: vi.fn((..._args: unknown[]): unknown => ({
    __appCheck: true,
  })),
  getToken: vi.fn(async (): Promise<{ token: string }> => ({ token: 't' })),
  recaptchaGetToken: vi.fn(async (): Promise<unknown> => ({
    token: 'recaptcha-exchanged',
  })),
  recaptchaKeys: [] as string[],
  customTokens: [] as Array<() => Promise<{ token: string }>>,
  connectFunctionsEmulator: vi.fn(),
  httpsCallableFromURL: vi.fn((_fns: unknown, url: string) => url),
}));

vi.mock('firebase/app', () => ({
  getApps: () => mocks.apps,
  initializeApp: (config: unknown) => {
    mocks.initializeApp(config);
    // `options` is what routeUrl reads the project id from.
    mocks.apps.push({ config, options: config });
  },
}));

vi.mock('firebase/app-check', () => ({
  initializeAppCheck: mocks.initializeAppCheck,
  getToken: mocks.getToken,
  ReCaptchaEnterpriseProvider: class {
    constructor(key: string) {
      mocks.recaptchaKeys.push(key);
    }
    // The SDK's internal entry point, which the widget bounds.
    getToken(): Promise<unknown> {
      return mocks.recaptchaGetToken();
    }
  },
  CustomProvider: class {
    constructor(options: { getToken: () => Promise<{ token: string }> }) {
      mocks.customTokens.push(options.getToken);
    }
  },
}));

vi.mock('firebase/functions', () => ({
  getFunctions: () => ({ __functions: true, app: mocks.apps[0] }),
  connectFunctionsEmulator: mocks.connectFunctionsEmulator,
  httpsCallableFromURL: mocks.httpsCallableFromURL,
}));

type Globals = {
  __MAPLE_APP_CHECK_TEST_TOKEN__?: string;
  __MAPLE_APP_CHECK_SITE_KEY__?: string;
  grecaptcha?: unknown;
};

/** Fresh module per test: App Check starts once per page. */
async function load() {
  vi.resetModules();
  return import('./firebase-init.js');
}

describe('getWidgetFunctions → App Check', () => {
  beforeEach(() => {
    mocks.apps.length = 0;
    mocks.recaptchaKeys.length = 0;
    mocks.customTokens.length = 0;
    vi.clearAllMocks();
    vi.stubGlobal('window', {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete (globalThis as Globals).__MAPLE_APP_CHECK_TEST_TOKEN__;
  });

  it('starts reCAPTCHA Enterprise App Check once the prod key is set', async () => {
    const mod = await load();
    mod.RECAPTCHA_ENTERPRISE_SITE_KEY.prod = 'site-key-prod';

    mod.getWidgetFunctions('prod');
    mod.getWidgetFunctions('prod');

    expect(mocks.initializeAppCheck).toHaveBeenCalledOnce();
    expect(mocks.recaptchaKeys).toEqual(['site-key-prod']);
    expect(mocks.initializeAppCheck.mock.calls[0][1]).toMatchObject({
      isTokenAutoRefreshEnabled: true,
    });
  });

  it('waits to be told, for a widget that reads first', async () => {
    const mod = await load();
    mod.RECAPTCHA_ENTERPRISE_SITE_KEY.prod = 'site-key-prod';

    mod.getWidgetFunctions('prod', { appCheck: 'later' });
    expect(mocks.initializeAppCheck).not.toHaveBeenCalled();

    mod.startAppCheck('prod');
    mod.startAppCheck('prod');
    expect(mocks.initializeAppCheck).toHaveBeenCalledOnce();
  });

  it('uses the dev key for the dev project', async () => {
    const mod = await load();
    mod.RECAPTCHA_ENTERPRISE_SITE_KEY.dev = 'site-key-dev';

    mod.getWidgetFunctions('dev');

    expect(mocks.recaptchaKeys).toEqual(['site-key-dev']);
  });

  it('skips App Check while the key is empty', async () => {
    const mod = await load();
    mod.RECAPTCHA_ENTERPRISE_SITE_KEY.prod = '';

    mod.getWidgetFunctions('prod');

    expect(mocks.initializeAppCheck).not.toHaveBeenCalled();
  });

  it('skips App Check against the emulator', async () => {
    const mod = await load();
    mod.RECAPTCHA_ENTERPRISE_SITE_KEY.dev = 'site-key-dev';

    mod.getWidgetFunctions('emulator');

    expect(mocks.initializeAppCheck).not.toHaveBeenCalled();
    expect(mocks.connectFunctionsEmulator).toHaveBeenCalled();
  });

  it('skips App Check during server rendering', async () => {
    vi.unstubAllGlobals();
    const mod = await load();
    mod.RECAPTCHA_ENTERPRISE_SITE_KEY.prod = 'site-key-prod';

    mod.getWidgetFunctions('prod');

    expect(mocks.initializeAppCheck).not.toHaveBeenCalled();
  });

  it('runs real reCAPTCHA against the emulator when the harness asks', async () => {
    (globalThis as Globals).__MAPLE_APP_CHECK_SITE_KEY__ = 'harness-key';
    const mod = await load();

    mod.getWidgetFunctions('emulator');

    expect(mocks.recaptchaKeys).toEqual(['harness-key']);
    delete (globalThis as Globals).__MAPLE_APP_CHECK_SITE_KEY__;
  });

  it('uses a fixed token when a story sets the test global', async () => {
    (globalThis as Globals).__MAPLE_APP_CHECK_TEST_TOKEN__ = 'story-token';
    const mod = await load();

    mod.getWidgetFunctions('emulator');

    expect(mocks.initializeAppCheck).toHaveBeenCalledOnce();
    expect(mocks.recaptchaKeys).toEqual([]);
    await expect(mocks.customTokens[0]()).resolves.toMatchObject({
      token: 'story-token',
    });
  });

  it('keeps the widget working if App Check fails to start', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.initializeAppCheck.mockImplementationOnce(() => {
      throw new Error('already initialized');
    });
    const mod = await load();
    mod.RECAPTCHA_ENTERPRISE_SITE_KEY.prod = 'site-key-prod';

    expect(() => mod.getWidgetFunctions('prod')).not.toThrow();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

/**
 * A blocked reCAPTCHA script never answers, and Firebase's callable client
 * waits for the token before its own timeout starts. Unbounded, every call
 * from the widget would hang, the hosted checkout link included.
 */
describe('boundedRecaptchaProvider', () => {
  type Internal = { getToken: () => Promise<unknown> };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as Globals).grecaptcha;
  });

  it('passes a token straight through', async () => {
    const { boundedRecaptchaProvider } = await load();
    const provider = boundedRecaptchaProvider('k') as unknown as Internal;

    await expect(provider.getToken()).resolves.toEqual({
      token: 'recaptcha-exchanged',
    });
  });

  it('gives up after the wait, then fails at once while the script is missing', async () => {
    mocks.recaptchaGetToken.mockReturnValue(new Promise(() => undefined));
    const { boundedRecaptchaProvider } = await load();
    const provider = boundedRecaptchaProvider('k', 5000) as unknown as Internal;

    const first = provider.getToken();
    const firstSettled = expect(first).rejects.toThrow('did not answer');
    await vi.advanceTimersByTimeAsync(5000);
    await firstSettled;

    // No second wait: the page pays for a blocked script once.
    await expect(provider.getToken()).rejects.toThrow('did not load');
    mocks.recaptchaGetToken.mockReset();
  });

  it('tries again once the script has turned up', async () => {
    mocks.recaptchaGetToken.mockReturnValueOnce(new Promise(() => undefined));
    const { boundedRecaptchaProvider } = await load();
    const provider = boundedRecaptchaProvider('k', 5000) as unknown as Internal;

    const first = expect(provider.getToken()).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(5000);
    await first;

    (globalThis as Globals).grecaptcha = { enterprise: {} };
    await expect(provider.getToken()).resolves.toEqual({
      token: 'recaptcha-exchanged',
    });
  });
});

/**
 * Checked when the widget mounts, so a browser that cannot pass App Check is
 * sent to Square's hosted checkout before the buyer fills in the form, rather
 * than refused when they press pay.
 */
describe('checkWidgetVerification', () => {
  beforeEach(() => {
    mocks.apps.length = 0;
    vi.clearAllMocks();
    vi.stubGlobal('window', {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function startProd() {
    const mod = await load();
    mod.RECAPTCHA_ENTERPRISE_SITE_KEY.prod = 'site-key-prod';
    mod.getWidgetFunctions('prod');
    return mod;
  }

  it('passes when a token comes back, and reuses the cached one', async () => {
    const mod = await startProd();

    await expect(mod.checkWidgetVerification()).resolves.toBe(true);
    // Not forced: the payment call that follows gets the same cached token.
    expect(mocks.getToken).toHaveBeenCalledWith({ __appCheck: true }, false);
  });

  it('fails when reCAPTCHA or the token exchange fails', async () => {
    mocks.getToken.mockRejectedValueOnce(new Error('appCheck/recaptcha-error'));
    const mod = await startProd();

    await expect(mod.checkWidgetVerification()).resolves.toBe(false);
  });

  it('fails when reCAPTCHA never answers (its script was blocked)', async () => {
    vi.useFakeTimers();
    mocks.getToken.mockReturnValueOnce(new Promise(() => undefined));
    const mod = await startProd();

    const result = mod.checkWidgetVerification(5000);
    await vi.advanceTimersByTimeAsync(5000);

    await expect(result).resolves.toBe(false);
  });

  it('passes without asking where the project only monitors App Check', async () => {
    const mod = await load();
    mod.RECAPTCHA_ENTERPRISE_SITE_KEY.dev = 'site-key-dev';
    mod.APP_CHECK_ENFORCED.dev = false;
    mod.getWidgetFunctions('dev');

    await expect(mod.checkWidgetVerification()).resolves.toBe(true);
    expect(mocks.getToken).not.toHaveBeenCalled();
  });

  it('checks when the harness stands in for prod', async () => {
    (globalThis as Globals).__MAPLE_APP_CHECK_SITE_KEY__ = 'harness-key';
    mocks.getToken.mockRejectedValueOnce(new Error('appCheck/recaptcha-error'));
    const mod = await load();
    mod.getWidgetFunctions('emulator');

    await expect(mod.checkWidgetVerification()).resolves.toBe(false);
    delete (globalThis as Globals).__MAPLE_APP_CHECK_SITE_KEY__;
  });

  it('passes without asking when App Check is not running here', async () => {
    const mod = await load();
    mod.getWidgetFunctions('emulator');

    await expect(mod.checkWidgetVerification()).resolves.toBe(true);
    expect(mocks.getToken).not.toHaveBeenCalled();
  });

  it('passes without asking when App Check failed to start', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.initializeAppCheck.mockImplementationOnce(() => {
      throw new Error('already initialized');
    });
    const mod = await startProd();

    // Nothing to check against: the server decides, as before.
    await expect(mod.checkWidgetVerification()).resolves.toBe(true);
    warn.mockRestore();
  });
});

/**
 * The widget builds router URLs itself (it has no Next.js config to lean on),
 * and a wrong shape is a 404 on every public read — so every shape is pinned.
 */
describe('router URLs from the widget', () => {
  beforeEach(() => {
    mocks.apps.length = 0;
    vi.clearAllMocks();
  });

  it('addresses the deployed prod router', async () => {
    const { getWidgetFunctions, routeUrl } = await load();
    const functions = getWidgetFunctions('prod');

    expect(routeUrl(functions, 'publicSite', 'getPublicClass')).toBe(
      'https://us-east4-maple-and-spruce.cloudfunctions.net/publicSite/getPublicClass',
    );
  });

  it('addresses the deployed dev router', async () => {
    const { getWidgetFunctions, routeUrl } = await load();
    const functions = getWidgetFunctions('dev');

    expect(routeUrl(functions, 'publicSite', 'lookupDiscount')).toBe(
      'https://us-east4-maple-and-spruce-dev.cloudfunctions.net/publicSite/lookupDiscount',
    );
  });

  it("uses the emulator's path shape once the emulator is connected", async () => {
    const { getWidgetFunctions, routeUrl } = await load();
    const functions = getWidgetFunctions('emulator');

    expect(mocks.connectFunctionsEmulator).toHaveBeenCalledWith(
      functions,
      '127.0.0.1',
      5001,
    );
    expect(
      routeUrl(functions, 'publicSite', 'getPublicMusicTogetherDemos'),
    ).toBe(
      'http://127.0.0.1:5001/maple-and-spruce-dev/us-east4/publicSite/getPublicMusicTogetherDemos',
    );
  });

  it('hands that URL to httpsCallableFromURL', async () => {
    const { getWidgetFunctions, routeCallable } = await load();
    const functions = getWidgetFunctions('prod');

    routeCallable(functions, 'publicSite', 'getRegistrationStatus');

    expect(mocks.httpsCallableFromURL).toHaveBeenCalledWith(
      functions,
      'https://us-east4-maple-and-spruce.cloudfunctions.net/publicSite/getRegistrationStatus',
    );
  });
});

/**
 * Standalone Firebase initialization for the Webflow widget.
 *
 * Avoids process.env and hostname detection used by the Next.js app.
 * Environment is passed explicitly as a prop from the Webflow component.
 */
import {
  initializeApp,
  getApps,
  type FirebaseApp,
  type FirebaseOptions,
} from 'firebase/app';
import {
  initializeAppCheck,
  getToken,
  ReCaptchaEnterpriseProvider,
  CustomProvider,
  type AppCheck,
} from 'firebase/app-check';
import {
  getFunctions,
  connectFunctionsEmulator,
  httpsCallableFromURL,
  type Functions,
} from 'firebase/functions';

const prodConfig: FirebaseOptions = {
  apiKey: 'AIzaSyCPcBR2xmErLQKo-fipRbM6pnOSbLMgi2U',
  authDomain: 'maple-and-spruce.firebaseapp.com',
  projectId: 'maple-and-spruce',
  storageBucket: 'maple-and-spruce.firebasestorage.app',
  messagingSenderId: '138840458966',
  appId: '1:138840458966:web:8c0975e42c94247abb6b77',
};

const devConfig: FirebaseOptions = {
  apiKey: 'AIzaSyAFCM6IHepC14MoMYQofiiye8v_gkYv5Cw',
  authDomain: 'maple-and-spruce-dev.firebaseapp.com',
  projectId: 'maple-and-spruce-dev',
  storageBucket: 'maple-and-spruce-dev.firebasestorage.app',
  messagingSenderId: '1062803455357',
  appId: '1:1062803455357:web:e1f3cf4cb54fb18dc6e014',
};

const FUNCTIONS_REGION = 'us-east4';

/**
 * reCAPTCHA Enterprise site keys for App Check (ADR-037), per project.
 *
 * Site keys are public identifiers, like the apiKey above. While a key is
 * empty, App Check is not initialized for that project and calls go out
 * without a token, which the functions accept in `monitor` mode.
 */
export const RECAPTCHA_ENTERPRISE_SITE_KEY: Record<'prod' | 'dev', string> = {
  // "Webflow widgets App Check (prod)" in maple-and-spruce: the Webflow site's
  // domains only.
  prod: '6LeWQuctAAAAAOsL88xUrOMhEyLqH2XuHQt2qf5U',
  // "Webflow widgets App Check (dev)" in maple-and-spruce-dev: the same
  // domains plus localhost and the registration test site.
  dev: '6Ld6UOctAAAAAIpBnMt-FssLGTI-IHlRJ2mDAB7M',
};

let cachedEnv: string | null = null;
let emulatorConnected = false;
let appCheck: AppCheck | null = null;
let appCheckEnforced = false;

/**
 * Whether each project's functions refuse a call without a valid App Check
 * token: `APP_CHECK_MODE` in `.env.prod` / `.env.dev` (enforce vs monitor).
 * `app-check-config.spec.ts` keeps the two in step.
 *
 * Only where it is enforced does a missing token cost the buyer anything, so
 * only there does the widget steer them to the hosted checkout. In dev the
 * post-merge E2E runs in a headless browser that never gets a token, and pays
 * by card regardless.
 */
export const APP_CHECK_ENFORCED: Record<'prod' | 'dev', boolean> = {
  prod: true,
  dev: false,
};

/**
 * Stories and harnesses can set `globalThis.__MAPLE_APP_CHECK_TEST_TOKEN__`
 * to have every call carry a fixed App Check token, without reCAPTCHA.
 * Same global indirection as the emulator port below.
 */
function getTestAppCheckToken(): string | undefined {
  return (globalThis as { __MAPLE_APP_CHECK_TEST_TOKEN__?: string })
    .__MAPLE_APP_CHECK_TEST_TOKEN__;
}

/**
 * The registration e2e harness sets `globalThis.__MAPLE_APP_CHECK_SITE_KEY__`
 * to run real reCAPTCHA App Check against the emulator, which otherwise skips
 * it, so a test can block reCAPTCHA and watch what a buyer would see.
 */
function getSiteKeyOverride(): string | undefined {
  return (globalThis as { __MAPLE_APP_CHECK_SITE_KEY__?: string })
    .__MAPLE_APP_CHECK_SITE_KEY__;
}

/**
 * How long one App Check token request may wait on reCAPTCHA before the
 * call goes out without a token.
 */
export const RECAPTCHA_WAIT_MS = 5_000;

/**
 * reCAPTCHA Enterprise App Check that cannot hold the widget up.
 *
 * When reCAPTCHA's script is blocked (a privacy filter, a network that
 * refuses google.com), the SDK waits for the script's onload, which never
 * fires. Firebase's callable client fetches the token before its own timeout
 * starts, so every call from the widget would then hang for good: the class
 * would never load, and not even Square's hosted checkout could be reached.
 *
 * So the provider's token request is bounded. Past `RECAPTCHA_WAIT_MS` it
 * fails, the SDK records the error, and the call goes out without a token
 * (which the function judges by its App Check mode). After one such stall,
 * later requests fail at once until the script turns up, so a blocked page
 * pays the wait once, not on every call.
 *
 * `getToken` is the provider's internal entry point (the SDK calls
 * `provider.getToken()`); the e2e suite blocks reCAPTCHA for real, so an SDK
 * change that bypasses this wrapper fails there.
 */
export function boundedRecaptchaProvider(
  siteKey: string,
  waitMs: number = RECAPTCHA_WAIT_MS,
): ReCaptchaEnterpriseProvider {
  const provider = new ReCaptchaEnterpriseProvider(siteKey);
  const internal = provider as unknown as {
    getToken: (...args: unknown[]) => Promise<unknown>;
  };
  const original = internal.getToken.bind(provider);
  let stalled = false;
  internal.getToken = (...args: unknown[]) => {
    if (stalled && !recaptchaScriptLoaded()) {
      return Promise.reject(new Error('reCAPTCHA did not load'));
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([
      original(...args),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          stalled = true;
          reject(new Error('reCAPTCHA did not answer'));
        }, waitMs);
      }),
    ]).finally(() => clearTimeout(timer));
  };
  return provider;
}

function recaptchaScriptLoaded(): boolean {
  return !!(globalThis as { grecaptcha?: { enterprise?: unknown } }).grecaptcha
    ?.enterprise;
}

/**
 * Start App Check once per page, in the browser only.
 *
 * Code components server-render a static shell, so this must not run there.
 * Never throws: a widget that cannot get a token still works, and the
 * function decides what an untokened call is worth.
 */
function ensureAppCheck(app: FirebaseApp, env: string): void {
  if (appCheck || typeof window === 'undefined') return;

  const testToken = getTestAppCheckToken();
  const siteKey =
    getSiteKeyOverride() ??
    (env === 'prod'
      ? RECAPTCHA_ENTERPRISE_SITE_KEY.prod
      : env === 'dev'
        ? RECAPTCHA_ENTERPRISE_SITE_KEY.dev
        : '');
  if (!testToken && !siteKey) return;

  // The harness's site key override stands in for prod, enforcement included.
  appCheckEnforced =
    !!getSiteKeyOverride() ||
    (env === 'prod' && APP_CHECK_ENFORCED.prod) ||
    (env === 'dev' && APP_CHECK_ENFORCED.dev);

  try {
    appCheck = initializeAppCheck(app, {
      provider: testToken
        ? new CustomProvider({
            getToken: async () => ({
              token: testToken,
              expireTimeMillis: Date.now() + 60 * 60 * 1000,
            }),
          })
        : boundedRecaptchaProvider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (error) {
    console.warn('[maple] App Check unavailable', error);
  }
}

/**
 * Start App Check for a widget that asked for it `later`. Calls made after
 * this carry a token. Safe to call more than once.
 */
export function startAppCheck(env: string): void {
  ensureAppCheck(getApps()[0], env);
}

/**
 * How long to wait for the first App Check token before treating this browser
 * as one that cannot get one. reCAPTCHA normally answers in a second or two,
 * and a blocked script already fails after `RECAPTCHA_WAIT_MS`; this is the
 * backstop for anything else that never settles.
 */
export const APP_CHECK_PREFLIGHT_TIMEOUT_MS = 15_000;

/**
 * Whether this browser can get an App Check token (ADR-037), checked when the
 * widget mounts rather than when the buyer presses pay.
 *
 * Browsers built into other apps (Facebook, Instagram) often cannot finish
 * reCAPTCHA. The payment endpoints then refuse the call, so a buyer there
 * would fill in the whole form only to be turned away. Knowing early lets the
 * form send them to Square's hosted checkout, which needs no token, from the
 * start.
 *
 * Resolves true when App Check is not running here (no key, the emulator,
 * server rendering) or this project only monitors it: nothing is refused for
 * a missing token there.
 * Never rejects. The token it fetches is cached by the SDK, so the payment
 * call that follows reuses it instead of asking again.
 */
export async function checkWidgetVerification(
  timeoutMs: number = APP_CHECK_PREFLIGHT_TIMEOUT_MS,
): Promise<boolean> {
  if (!appCheck || !appCheckEnforced) return true;
  const instance = appCheck;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      getToken(instance, false).then(() => true),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
  } catch {
    // reCAPTCHA failed, or the token exchange was refused or throttled. The
    // payment call would go out without a token, so it would be refused too.
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolve the local emulator host:port for `env="emulator"`. Host is
 * always 127.0.0.1; the port comes from a global the harness sets at
 * boot (`globalThis.__MAPLE_FUNCTIONS_EMULATOR_PORT__`) and defaults
 * to the Firebase default 5001 when the global isn't there.
 *
 * The global indirection (instead of `import.meta.env`) keeps this
 * file compatible with the CommonJS tsconfig the Webflow component
 * build uses — `import.meta` triggers TS1470 there. The Vite harness
 * sets the global from its own ESM entry point.
 */
function getEmulatorEndpoint(): { host: string; port: number } {
  const port =
    (globalThis as { __MAPLE_FUNCTIONS_EMULATOR_PORT__?: number })
      .__MAPLE_FUNCTIONS_EMULATOR_PORT__ ?? 5001;
  return { host: '127.0.0.1', port };
}

/**
 * `appCheck: 'later'` leaves App Check off until `startAppCheck`. Every call
 * waits for a token once it is on, and the token waits for reCAPTCHA (359kb):
 * 1.5s on a computer, over 5s on a slow phone. The public reads a widget makes
 * on mount do not need one, so a widget can fetch first and start it after.
 */
export function getWidgetFunctions(
  env: string,
  options: { appCheck?: 'now' | 'later' } = {},
) {
  // 'emulator' uses the dev project so projectId/region match what
  // `firebase emulators:exec --project=maple-and-spruce-dev` boots.
  const config = env === 'prod' ? prodConfig : devConfig;

  if (getApps().length === 0 || cachedEnv !== env) {
    if (getApps().length === 0) {
      initializeApp(config);
    }
    cachedEnv = env;
  }

  if (options.appCheck !== 'later') startAppCheck(env);

  const functions = getFunctions(undefined, FUNCTIONS_REGION);

  if (env === 'emulator' && !emulatorConnected) {
    const { host, port } = getEmulatorEndpoint();
    connectFunctionsEmulator(functions, host, port);
    emulatorConnected = true;
  }

  return functions;
}

/**
 * A callable for one route on a domain router (ADR-029), such as the
 * `publicSite` reads the widgets make on mount.
 *
 * A router is one Cloud Function serving many endpoints, so the endpoint is in
 * the URL path and `httpsCallable(functions, name)` cannot address it. The URL
 * is built from the same `functions` instance the widget already holds, so the
 * project and emulator choice made in `getWidgetFunctions` carry over.
 */
export function routeCallable<TRequest, TResponse>(
  functions: Functions,
  router: string,
  route: string,
) {
  return httpsCallableFromURL<TRequest, TResponse>(
    functions,
    routeUrl(functions, router, route),
  );
}

/**
 * The URL of one router route. The emulator's shape differs from production's,
 * and getting it wrong is a 404 on every call, so both are spelled out:
 *   emulator  http://127.0.0.1:<port>/<projectId>/<region>/<router>/<route>
 *   deployed  https://<region>-<projectId>.cloudfunctions.net/<router>/<route>
 */
export function routeUrl(
  functions: Functions,
  router: string,
  route: string,
): string {
  const projectId = functions.app.options.projectId;
  if (emulatorConnected) {
    const { host, port } = getEmulatorEndpoint();
    return `http://${host}:${port}/${projectId}/${FUNCTIONS_REGION}/${router}/${route}`;
  }
  return `https://${FUNCTIONS_REGION}-${projectId}.cloudfunctions.net/${router}/${route}`;
}

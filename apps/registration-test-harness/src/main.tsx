/**
 * Registration test harness — minimal Vite app that mounts the
 * production `RegistrationWidget` against either local Firebase
 * emulators (PR-check) or the deployed dev project (post-merge).
 *
 * Used by `apps/registration-e2e/` Playwright tests to exercise the
 * full FE→BE wiring (widget → callable → Firestore + Square sandbox)
 * end-to-end, the same way a customer hits it in production.
 *
 * Selecting which class to load:
 *   ?classId=<id>       — required (seeded ahead of time)
 *   ?giftCards=show     — turn on "Have a gift card or class voucher?" in class checkout
 *                         (the Webflow `giftCardsEnabled` switch)
 *   ?formLayout=short   — the short registration form (the Webflow `formLayout`
 *                         setting). `?design=new` shows it too, as on the site.
 *
 * Gift card buy page instead of a class:
 *   ?giftCard=1         — mounts the production `GiftCardWidget`
 *   ?giftClass=<classId> — with ?giftCard=1, preselects that class's type
 *
 * Digital wallets (off unless asked for, as on Webflow):
 *   ?wallets=show               — Google Pay inline + the Apple Pay popup button
 *   ?applePayCheckoutUrl=<url>  — where the Apple Pay popup opens (default:
 *                                 business-dev). Apple Pay itself only runs on
 *                                 a domain registered with Square, over HTTPS.
 *
 * Bot check (App Check, ADR-037):
 *   ?appCheck=recaptcha — run real reCAPTCHA App Check with the dev site key,
 *                         even against the emulator (which otherwise skips
 *                         it), so a test can block reCAPTCHA and see what a
 *                         buyer in such a browser gets.
 *
 * Rendering like Webflow does:
 *   ?shadow=1        — mount the widget inside a shadow root, as Webflow code
 *                      components are. SquareCardForm takes a different path
 *                      there (its payment fields live outside the shadow root).
 *   ?width=<px>      — cap the widget's width, e.g. 290 for the class page's
 *                      sidebar column.
 *
 * Selecting which backend to call:
 *   VITE_TARGET_ENV=emulator (default) — 127.0.0.1 functions emulator
 *   VITE_TARGET_ENV=dev               — deployed maple-and-spruce-dev
 *
 * Square sandbox creds (both browser-public — not secrets):
 *   VITE_SQUARE_APPLICATION_ID — sandbox app ID from Square Developer
 *   VITE_SQUARE_LOCATION_ID    — sandbox location ID
 * Sourced from `.env.dev` at build time and forwarded through
 * vite.config.mts's `define` block (see build-check.yml +
 * firebase-functions-merge.yml).
 */
import { StrictMode, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import createCache from '@emotion/cache';
import { CacheProvider } from '@emotion/react';
// Import directly from the module path (not via Webflow component shim)
// to avoid pulling in @webflow/react. The boundary rule is skipped in
// CI (no cached Nx project graph there) but trips local lint, so it's
// disabled inline here.
// oxlint-disable-next-line @nx/enforce-module-boundaries
import { RegistrationWidget } from '../../webflow-components/src/RegistrationWidget';
// oxlint-disable-next-line @nx/enforce-module-boundaries
import { MusicTogetherRegistrationWidget } from '../../webflow-components/src/MusicTogetherRegistrationWidget';
// oxlint-disable-next-line @nx/enforce-module-boundaries
import { GiftCardWidget } from '../../webflow-components/src/GiftCardWidget';
// oxlint-disable-next-line @nx/enforce-module-boundaries
import { RECAPTCHA_ENTERPRISE_SITE_KEY } from '../../webflow-components/src/firebase-init';

const targetEnv = import.meta.env['VITE_TARGET_ENV'] ?? 'emulator';

// Tell firebase-init which emulator port to point at — only matters
// when targetEnv === 'emulator'. Setting it unconditionally is
// harmless because the dev/prod branches in firebase-init don't read
// it. Read from VITE_FUNCTIONS_EMULATOR_PORT (defined at build time
// in vite.config.mts so EMULATOR_PORT_OFFSET in worktrees flows
// through). 5001 is the Firebase default when no offset.
const port = Number.parseInt(
  import.meta.env['VITE_FUNCTIONS_EMULATOR_PORT'] ?? '5001',
  10
);
(
  globalThis as { __MAPLE_FUNCTIONS_EMULATOR_PORT__?: number }
).__MAPLE_FUNCTIONS_EMULATOR_PORT__ = port;

// Must be set before the widget first calls getWidgetFunctions.
if (new URLSearchParams(window.location.search).get('appCheck') === 'recaptcha') {
  (
    globalThis as { __MAPLE_APP_CHECK_SITE_KEY__?: string }
  ).__MAPLE_APP_CHECK_SITE_KEY__ = RECAPTCHA_ENTERPRISE_SITE_KEY.dev;
}

// Real sandbox creds — the SDK loads from sandbox.web.squarecdn.com
// (see SquareCardForm.tsx; any env !== 'prod' selects sandbox), and
// the IDs below bind tokenization to our merchant.
const squareApplicationId = import.meta.env['VITE_SQUARE_APPLICATION_ID'];
const squareLocationId = import.meta.env['VITE_SQUARE_LOCATION_ID'];

// Music Together's SEPARATE Square account — bound to the MT widget so a card
// tokenized here can only be charged by MT's account (see routing assertion in
// the music-together-e2e spec).
const mtSquareApplicationId = import.meta.env['VITE_MT_SQUARE_APPLICATION_ID'];
const mtSquareLocationId = import.meta.env['VITE_MT_SQUARE_LOCATION_ID'];

/**
 * Renders children inside a shadow root with emotion styles injected there,
 * the way Webflow's emotionShadowDomDecorator mounts a code component.
 */
function ShadowMount({
  width,
  children,
}: {
  width?: number;
  children: ReactNode;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<{
    root: ShadowRoot;
    cache: ReturnType<typeof createCache>;
  } | null>(null);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || target) return;
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    setTarget({ root, cache: createCache({ key: 'harness', container: root }) });
  }, [target]);

  return (
    <div style={{ maxWidth: width, margin: width ? '24px auto' : undefined }}>
      <div ref={hostRef} />
      {target &&
        createPortal(
          <CacheProvider value={target.cache}>{children}</CacheProvider>,
          target.root
        )}
    </div>
  );
}

function HarnessBanner({ label }: { label: string }) {
  // Small banner so a human visiting the deployed harness can tell which
  // backend + widget it's pointing at.
  return (
    <div
      data-testid="harness-banner"
      style={{
        padding: '4px 8px',
        fontFamily: 'system-ui',
        fontSize: 12,
        background: targetEnv === 'dev' ? '#fff7c2' : '#e2e2e2',
        borderBottom: '1px solid #ccc',
      }}
    >
      {label} — backend: <strong>{targetEnv}</strong>
    </div>
  );
}

/**
 * Music Together enrollment harness view. Selected by `?mtSectionId=<id>`.
 * Mounts the production `MusicTogetherRegistrationWidget` with MT's own Square
 * sandbox credentials so the enrollment E2E drives the real family checkout.
 */
function MusicTogetherApp({ sectionId }: { sectionId: string }) {
  if (!mtSquareApplicationId || !mtSquareLocationId) {
    return (
      <div style={{ padding: 24, fontFamily: 'system-ui' }}>
        <h2>Missing Music Together Square sandbox credentials</h2>
        <p>
          The harness build did not receive{' '}
          <code>VITE_MT_SQUARE_APPLICATION_ID</code> /{' '}
          <code>VITE_MT_SQUARE_LOCATION_ID</code>. Check the workflow that
          built this bundle.
        </p>
      </div>
    );
  }

  return (
    <>
      <HarnessBanner label="Music Together registration test harness" />
      <MusicTogetherRegistrationWidget
        sectionId={sectionId}
        squareAppId={mtSquareApplicationId}
        squareLocationId={mtSquareLocationId}
        env={targetEnv}
        policiesUrl="https://www.mapleandsprucefolkarts.com/music-together-policies"
      />
    </>
  );
}

function App() {
  const params = new URLSearchParams(window.location.search);
  const mtSectionId = params.get('mtSectionId') ?? '';
  const classId = params.get('classId') ?? '';
  const showDigitalWallets = params.get('wallets') === 'show' ? 'show' : 'hide';
  const applePayCheckoutUrl =
    params.get('applePayCheckoutUrl') ??
    'https://business-dev.mapleandsprucefolkarts.com/apple-pay-checkout';
  const shadow = params.get('shadow') === '1';
  const width = Number(params.get('width')) || undefined;

  // Music Together enrollment flow takes precedence when its param is present.
  if (mtSectionId) {
    return <MusicTogetherApp sectionId={mtSectionId} />;
  }

  if (params.get('giftCard') === '1') {
    if (!squareApplicationId || !squareLocationId) {
      return <div style={{ padding: 24 }}>Missing Square sandbox credentials.</div>;
    }
    const giftCard = (
      <GiftCardWidget
        squareAppId={squareApplicationId}
        squareLocationId={squareLocationId}
        env={targetEnv}
      />
    );
    return (
      <>
        <HarnessBanner label="Gift card test harness" />
        {shadow ? <ShadowMount width={width}>{giftCard}</ShadowMount> : giftCard}
      </>
    );
  }

  if (!classId) {
    return (
      <div style={{ padding: 24, fontFamily: 'system-ui' }}>
        <h2>Missing ?classId query param</h2>
        <p>
          The harness expects the test runner to pass a seeded class ID
          via the URL: <code>?classId=&lt;id&gt;</code>.
        </p>
        <p>
          Backend target: <code>{targetEnv}</code>
        </p>
      </div>
    );
  }

  if (!squareApplicationId || !squareLocationId) {
    return (
      <div style={{ padding: 24, fontFamily: 'system-ui' }}>
        <h2>Missing Square sandbox credentials</h2>
        <p>
          The harness build did not receive{' '}
          <code>VITE_SQUARE_APPLICATION_ID</code> /{' '}
          <code>VITE_SQUARE_LOCATION_ID</code>. Check the workflow that
          built this bundle.
        </p>
      </div>
    );
  }

  const widget = (
    <RegistrationWidget
      classId={classId}
      squareAppId={squareApplicationId}
      squareLocationId={squareLocationId}
      env={targetEnv}
      showDigitalWallets={showDigitalWallets}
      applePayCheckoutUrl={applePayCheckoutUrl}
      giftCardsEnabled={params.get('giftCards') === 'show' ? 'show' : 'hide'}
      formLayout={params.get('formLayout') === 'short' ? 'short' : 'full'}
    />
  );

  return (
    <>
      {/* Small banner so a human visiting the deployed harness can tell
          which backend it's pointing at. Without the banner it would be
          ambiguous whether you're hitting dev or an emulator. */}
      <div
        data-testid="harness-banner"
        style={{
          padding: '4px 8px',
          fontFamily: 'system-ui',
          fontSize: 12,
          background: targetEnv === 'dev' ? '#fff7c2' : '#e2e2e2',
          borderBottom: '1px solid #ccc',
        }}
      >
        Registration test harness — backend: <strong>{targetEnv}</strong>
      </div>
      {shadow ? (
        <ShadowMount width={width}>{widget}</ShadowMount>
      ) : (
        <div style={{ maxWidth: width, margin: width ? '24px auto' : undefined }}>
          {widget}
        </div>
      )}
    </>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element in index.html');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>
);

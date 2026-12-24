'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  APPLE_PAY_MESSAGE,
  parseApplePayPageMessage,
  type ApplePayWindowMessage,
  type ApplePayWindowStep,
} from '@maple/ts/domain';
import logo from './maple-spruce-logo.png';

/* ---------- Square SDK types (local, no external imports) ---------- */

interface SquareTokenizeResult {
  status: string;
  token?: string;
  errors?: Array<{ message: string }>;
}

/**
 * Square's ApplePay has no `attach()` and emits no token event: the page draws
 * its own button and calls `tokenize()` from the click handler. Apple requires
 * that call to happen inside the click, with no await before it.
 */
interface SquareApplePay {
  tokenize: () => Promise<SquareTokenizeResult>;
}

interface SquarePaymentsInstance {
  paymentRequest: (req: {
    countryCode: string;
    currencyCode: string;
    total: { amount: string; label: string };
  }) => unknown;
  applePay: (paymentRequest: unknown) => Promise<SquareApplePay>;
}

export interface SquareSDK {
  payments: (
    applicationId: string,
    locationId: string,
  ) => Promise<SquarePaymentsInstance>;
}

/* ---------- Styles ---------- */

// Brand palette and type, matching mapleandsprucefolkarts.com. This page is
// the one buyers see outside the main site, so it has to look like it.
const BRAND = {
  cream: '#F6F5EF',
  border: '#D5D6C8',
  brown: '#4A3728',
  sage: '#6B7B5E',
  gray: '#7A7A6E',
  error: '#A23B2A',
  serif: 'Georgia, Times, "Times New Roman", serif',
};

const styles = {
  page: {
    minHeight: '100vh',
    backgroundColor: BRAND.cream,
    display: 'flex',
    flexDirection: 'column' as const,
    alignItems: 'center',
    padding: '32px 16px',
    boxSizing: 'border-box' as const,
    fontFamily: BRAND.serif,
    color: BRAND.brown,
  },
  card: {
    width: '100%',
    maxWidth: '400px',
    backgroundColor: '#ffffff',
    border: `1px solid ${BRAND.border}`,
    borderRadius: '12px',
    padding: '28px 24px',
    boxSizing: 'border-box' as const,
    textAlign: 'center' as const,
  },
  logo: {
    width: '96px',
    height: 'auto',
    display: 'block',
    margin: '0 auto 8px',
  },
  business: {
    fontSize: '20px',
    margin: '0 0 4px',
  },
  secureLine: {
    fontSize: '13px',
    color: BRAND.gray,
    margin: '0 0 24px',
  },
  summary: {
    borderTop: `1px solid ${BRAND.border}`,
    borderBottom: `1px solid ${BRAND.border}`,
    padding: '16px 0',
    margin: '0 0 24px',
  },
  label: {
    fontSize: '16px',
    margin: '0 0 8px',
    lineHeight: 1.4,
  },
  amount: {
    fontSize: '32px',
    fontWeight: 700 as const,
    margin: 0,
  },
  cancel: {
    fontFamily: BRAND.serif,
    fontSize: '14px',
    color: BRAND.gray,
    cursor: 'pointer',
    background: 'none',
    border: 'none',
    textDecoration: 'underline',
    padding: '8px',
  },
  status: {
    fontSize: '16px',
    color: BRAND.gray,
    margin: '8px 0',
  },
  error: {
    fontSize: '14px',
    color: BRAND.error,
    margin: '8px 0',
  },
  success: {
    fontSize: '18px',
    color: BRAND.sage,
    fontWeight: 700 as const,
    margin: '8px 0',
  },
  footer: {
    marginTop: '20px',
    fontSize: '13px',
    lineHeight: 1.6,
    color: BRAND.gray,
    textAlign: 'center' as const,
  },
  footerLink: {
    color: BRAND.gray,
  },
};

// Apple's own button, drawn by WebKit. React's inline styles cannot set the
// `-apple-pay-button-*` properties, so it is a class. Only Safari renders it,
// which is also the only browser that can reach the `ready` state.
const APPLE_PAY_BUTTON_CSS = `
.apple-pay-button {
  -webkit-appearance: -apple-pay-button;
  -apple-pay-button-type: pay;
  -apple-pay-button-style: black;
  display: block;
  width: 100%;
  height: 48px;
  margin-bottom: 8px;
  border-radius: 8px;
  border: none;
  cursor: pointer;
}
`;

const PAYMENT_NOT_AUTHORIZED =
  'Apple Pay didn’t complete, and you haven’t been charged. Close this window to try again or pay with a card.';

/** The class page never answered: it was closed, or the browser lost it. */
const PAGE_UNREACHABLE =
  'We couldn’t reach the class page, so you haven’t been charged. Close this window and pay with a card on the class page.';

/** The page has the payment but has not said how it went. */
const RESULT_SLOW =
  'This is taking longer than usual. Please check your email for a confirmation before trying again.';

/** How long the class page has to say it got the token. */
const RECEIVED_TIMEOUT_MS = 5_000;
/** How long paying for the registration may take before we stop waiting. */
const RESULT_TIMEOUT_MS = 90_000;

/* ---------- Inner component (uses useSearchParams) ---------- */

/** Load Square's Web Payments SDK for this application (sandbox or production). */
function loadSquareFromCdn(applicationId: string): Promise<SquareSDK> {
  const isSandbox = applicationId.startsWith('sandbox-');
  const sdkUrl = isSandbox
    ? 'https://sandbox.web.squarecdn.com/v1/square.js'
    : 'https://web.squarecdn.com/v1/square.js';

  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = sdkUrl;
    script.async = true;
    script.onload = (): void => {
      const square = (window as unknown as { Square?: SquareSDK }).Square;
      if (square) resolve(square);
      else reject(new Error('Square SDK failed to load.'));
    };
    script.onerror = (): void =>
      reject(new Error('Square SDK failed to load.'));
    document.head.appendChild(script);
  });
}

export interface ApplePayCheckoutProps {
  amountCents: number;
  applicationId: string;
  locationId: string;
  label: string;
  /** The class page's origin: the only one this window talks to. */
  allowedOrigin: string;
  /** Stories and tests pass a fake Square; the page loads the real one. */
  loadSquare?: (applicationId: string) => Promise<SquareSDK>;
}

export function ApplePayCheckout({
  amountCents,
  applicationId,
  locationId,
  label,
  allowedOrigin,
  loadSquare = loadSquareFromCdn,
}: ApplePayCheckoutProps): React.ReactElement {
  const [status, setStatus] = useState<
    'loading' | 'ready' | 'processing' | 'finishing' | 'success' | 'error'
  >('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const sdkLoaded = useRef(false);
  const applePayRef = useRef<SquareApplePay | null>(null);
  const timers = useRef<number[]>([]);

  const handleClose = useCallback((): void => {
    window.close();
  }, []);

  /** Tell the class page something. False when there is no page to tell. */
  const postToPage = useCallback(
    (message: ApplePayWindowMessage): boolean => {
      const opener = window.opener as Window | null;
      if (!opener || opener.closed) return false;
      try {
        opener.postMessage(message, allowedOrigin);
        return true;
      } catch {
        return false;
      }
    },
    [allowedOrigin],
  );

  const reportStep = useCallback(
    (step: ApplePayWindowStep): void => {
      postToPage({ type: APPLE_PAY_MESSAGE.status, step });
    },
    [postToPage],
  );

  const clearTimers = useCallback((): void => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  }, []);

  const fail = useCallback(
    (message: string): void => {
      clearTimers();
      setStatus('error');
      setErrorMessage(message);
    },
    [clearTimers],
  );

  // The class page answers with RECEIVED, then RESULT. Only RESULT ok means
  // the registration went through; Apple approving it is not the charge.
  useEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      if (event.origin !== allowedOrigin) return;
      const message = parseApplePayPageMessage(event.data);
      if (!message) return;
      if (message.type === APPLE_PAY_MESSAGE.received) {
        clearTimers();
        timers.current.push(
          window.setTimeout(() => fail(RESULT_SLOW), RESULT_TIMEOUT_MS),
        );
        return;
      }
      clearTimers();
      if (message.ok) {
        setStatus('success');
        timers.current.push(window.setTimeout(() => window.close(), 2500));
      } else {
        fail(message.message);
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
      clearTimers();
    };
  }, [allowedOrigin, clearTimers, fail]);

  const handleToken = useCallback(
    (tokenResult: SquareTokenizeResult): void => {
      if (tokenResult.status === 'OK' && tokenResult.token) {
        const sent = postToPage({
          type: APPLE_PAY_MESSAGE.token,
          token: tokenResult.token,
        });
        if (!sent) {
          fail(PAGE_UNREACHABLE);
          return;
        }
        setStatus('finishing');
        // Not even a "got it" back: the page is gone, so nothing was charged.
        timers.current.push(
          window.setTimeout(() => fail(PAGE_UNREACHABLE), RECEIVED_TIMEOUT_MS),
        );
      } else if (tokenResult.status === 'Cancel') {
        // The buyer closed the Apple Pay sheet; let them try again.
        reportStep('cancelled');
        setStatus('ready');
      } else {
        reportStep('not_authorized');
        console.error(
          '[apple-pay-checkout] Apple Pay did not authorize',
          tokenResult,
        );
        fail(PAYMENT_NOT_AUTHORIZED);
      }
    },
    [postToPage, reportStep, fail],
  );

  const initializeApplePay = useCallback(
    async (square: SquareSDK): Promise<void> => {
      const payments = await square.payments(applicationId, locationId);
      const paymentRequest = payments.paymentRequest({
        countryCode: 'US',
        currencyCode: 'USD',
        total: { amount: (amountCents / 100).toFixed(2), label },
      });

      applePayRef.current = await payments.applePay(paymentRequest);
      reportStep('ready');
      setStatus('ready');
    },
    [applicationId, locationId, amountCents, label, reportStep],
  );

  const handleApplePayClick = useCallback((): void => {
    const applePay = applePayRef.current;
    if (!applePay) return;
    setStatus('processing');
    applePay
      .tokenize()
      .then(handleToken)
      .catch((err: unknown) => {
        reportStep('not_authorized');
        console.error('[apple-pay-checkout] Apple Pay tokenize failed', err);
        fail(PAYMENT_NOT_AUTHORIZED);
      });
  }, [handleToken, reportStep, fail]);

  useEffect(() => {
    if (sdkLoaded.current) return;
    sdkLoaded.current = true;

    if (!applicationId || !locationId || !amountCents || !allowedOrigin) {
      setStatus('error');
      setErrorMessage(
        'Missing required parameters: amount, applicationId, locationId, and origin are all required.',
      );
      return;
    }

    loadSquare(applicationId).then(
      (square) =>
        initializeApplePay(square).catch((err: unknown) => {
          reportStep('unavailable');
          setStatus('error');
          // Square's own messages name SDK internals and link its docs. Buyers
          // get a plain sentence; the detail stays in the console for us.
          console.error('[apple-pay-checkout] Apple Pay unavailable', err);
          setErrorMessage(
            'Apple Pay isn’t available on this device. Close this window to pay with a card instead.',
          );
        }),
      () => {
        reportStep('sdk_failed');
        setStatus('error');
        setErrorMessage(
          'We couldn’t load secure checkout. Check your connection, or close this window to pay with a card.',
        );
      },
    );
  }, [
    applicationId,
    locationId,
    amountCents,
    allowedOrigin,
    initializeApplePay,
    loadSquare,
    reportStep,
  ]);

  const displayAmount = (amountCents / 100).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
  });

  return (
    <main style={styles.page}>
      <style>{APPLE_PAY_BUTTON_CSS}</style>
      <div style={styles.card}>
        <img src={logo.src} alt="" style={styles.logo} />
        <h1 style={styles.business}>Maple &amp; Spruce Folk Arts Collective</h1>
        <p style={styles.secureLine}>
          Secure checkout · Payment processed by Square
        </p>

        <div style={styles.summary}>
          <p style={styles.label}>{label}</p>
          <p style={styles.amount}>{displayAmount}</p>
        </div>

        {status === 'loading' && (
          <p style={styles.status}>Getting Apple Pay ready…</p>
        )}

        {status === 'ready' && (
          <>
            <button
              type="button"
              aria-label="Pay with Apple Pay"
              onClick={handleApplePayClick}
              className="apple-pay-button"
            />
            <button type="button" onClick={handleClose} style={styles.cancel}>
              Cancel and go back
            </button>
          </>
        )}

        {status === 'processing' && (
          <p style={styles.status}>Waiting for Apple Pay…</p>
        )}

        {status === 'finishing' && (
          <p style={styles.status} role="status">
            Finishing your registration… Please keep this window open.
          </p>
        )}

        {status === 'success' && (
          <>
            <p style={styles.success} role="status">
              You’re registered!
            </p>
            <p style={styles.status}>
              Your confirmation is on the class page and on its way to your
              email. If this window stays open, you can close it.
            </p>
          </>
        )}

        {status === 'error' && (
          <>
            <p style={styles.error} role="alert">
              {errorMessage}
            </p>
            <button type="button" onClick={handleClose} style={styles.cancel}>
              Close and go back
            </button>
          </>
        )}
      </div>

      <footer style={styles.footer}>
        688 Beulah Rd, Morgantown, WV 26508
        <br />
        <a
          style={styles.footerLink}
          href="mailto:katie@mapleandsprucefolkarts.com"
        >
          katie@mapleandsprucefolkarts.com
        </a>
        {' · '}
        <a style={styles.footerLink} href="tel:+13043144506">
          304-314-4506
        </a>
      </footer>
    </main>
  );
}

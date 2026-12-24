/**
 * A browser that cannot pass the bot check (App Check, ADR-037) still gets
 * a family registered.
 *
 * Facebook's and Instagram's built-in browsers, privacy filters and some
 * networks keep reCAPTCHA from finishing. In prod the payment endpoints then
 * refuse the call, so the widget checks for a token when it opens and, when
 * there is none, leads with Square's hosted checkout, which needs no token.
 *
 * This runs the real widget with real reCAPTCHA App Check (`?appCheck=
 * recaptcha`, which turns it on even against the emulator) and blocks
 * reCAPTCHA's script at the network, the harshest version of that browser:
 * the script never loads, so the App Check SDK would wait for it forever.
 * The spec proves three things no Storybook story can, because they need the
 * real SDKs:
 *
 * 1. the class still loads (no callable hangs waiting for a token),
 * 2. the form offers Square's checkout instead of a pay button that would
 *    be refused, and
 * 3. that button reaches a real Square checkout link.
 */
import { test, expect } from '@playwright/test';
import { fillCustomerInfo } from './square-helpers';

const CLASS_ID = process.env['TEST_CLASS_ID'];
if (!CLASS_ID) {
  throw new Error(
    'TEST_CLASS_ID missing — globalSetup must run before specs to seed and publish the per-run class doc ID.'
  );
}

const PRICE_LABEL = '$45.00'; // PUBLISHED_CLASS.priceCents = 4500

/** Where a Square sandbox payment link sends the buyer. */
const SQUARE_CHECKOUT = /square\.link|squareupsandbox\.com/;

test.describe('Bot check unavailable', () => {
  test.setTimeout(120_000);

  test('leads with Square checkout when reCAPTCHA cannot load', async ({
    page,
  }) => {
    const recaptchaRequests: string[] = [];
    await page.route(/\/recaptcha\//, (route) => {
      recaptchaRequests.push(route.request().url());
      return route.abort('blockedbyclient');
    });
    // Stop at Square's door: reaching it is the proof, and its page is
    // Square's to test.
    await page.route(SQUARE_CHECKOUT, (route) =>
      route.fulfill({ status: 200, body: 'Square checkout (stubbed by e2e)' })
    );

    await page.goto(`/?classId=${CLASS_ID}&appCheck=recaptcha`);

    // 1. The class loads, though no token will ever come.
    await expect(page.getByText(`1 x ${PRICE_LABEL}`)).toBeVisible({
      timeout: 30_000,
    });
    expect(recaptchaRequests.length).toBeGreaterThan(0);

    // 2. Square's checkout is the way to pay, with nothing alarming beside it.
    const hosted = page.getByRole('button', {
      name: /Continue to secure checkout/,
    });
    await expect(hosted).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: /Register & Pay/ })).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);

    // 3. It reaches a real Square checkout link. Square refuses reserved test
    // domains as the link's buyer email, so this one is the studio's own.
    await fillCustomerInfo(page, {
      name: 'E2E Blocked Browser',
      email: `e2e+blocked-${Date.now()}@mapleandsprucefolkarts.com`,
    });
    const linkRequest = page.waitForRequest(/createRegistrationCheckoutLink/);
    await hosted.click();
    await linkRequest;
    await expect(page).toHaveURL(SQUARE_CHECKOUT, { timeout: 60_000 });
  });
});

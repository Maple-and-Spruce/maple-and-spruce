// @vitest-environment node
/** What Webflow's server puts in the class page's HTML, before any script. */
import { describe, it, expect, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { RegistrationWidget } from '../RegistrationWidget';

vi.mock('../firebase-init', () => ({
  getWidgetFunctions: () => ({}),
  checkWidgetVerification: () => Promise.resolve(true),
  startAppCheck: () => undefined,
  routeCallable: () => () => new Promise(() => undefined),
}));

const html = (spotsDisplay?: string): string =>
  renderToString(
    <RegistrationWidget
      classId="class-1"
      squareAppId="sandbox-app"
      squareLocationId="LOC1"
      env="prod"
      applePayCheckoutUrl="https://example.com/apple-pay"
      showDigitalWallets="show"
      giftCardsEnabled="show"
      classTexts="show"
      spotsDisplay={spotsDisplay}
    />
  );

describe('the class page HTML', () => {
  it('has the form, its phone box and the text consent for an open class', () => {
    const page = html('3 spots remaining');
    expect(page).toContain('name="customerName"');
    expect(page).toContain('name="customerEmail"');
    expect(page).toMatch(/<input[^>]*type="tel"[^>]*name="customerPhone"|<input[^>]*name="customerPhone"[^>]*type="tel"/);
    expect(page).toContain('name="textReminders"');
    expect(page).toContain('name="textReview"');
    // Twilio's reviewers look for the consent wording beside the phone box.
    expect(page).toContain('Message and data');
    expect(page).toContain('/text-message-terms');
    expect(page).toContain('/privacy-policy');
    expect(page).toContain('3 spots available');
  });

  it('never offers the form for a full class, private hours, or an unknown count', () => {
    for (const display of ['Waitlist Available', '4 slots open', '0 spots remaining', '', undefined]) {
      const page = html(display);
      expect(page, String(display)).not.toContain('<input');
      expect(page, String(display)).toContain('role="progressbar"');
    }
  });
});

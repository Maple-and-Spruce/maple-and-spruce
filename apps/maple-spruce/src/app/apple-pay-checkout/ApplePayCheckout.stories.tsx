import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { APPLE_PAY_MESSAGE } from '@maple/ts/domain';
import { ApplePayCheckout, type SquareSDK } from './ApplePayCheckout';

/**
 * The Apple Pay window the class page opens. Apple approving a payment is not
 * the charge: the window says "registered" only when the class page answers
 * that the registration went through.
 *
 * Square is faked (Apple Pay approves at once), and so is the class page:
 * `window.opener` is a stand-in whose `postMessage` is a spy, and its replies
 * are dispatched as message events from the class page's origin.
 */

const TOKEN = 'cnon:apple-pay-story';

function fakeSquare(
  tokenize: () => Promise<{ status: string; token?: string }> = async () => ({
    status: 'OK',
    token: TOKEN,
  })
): () => Promise<SquareSDK> {
  return async () => ({
    payments: async () => ({
      paymentRequest: () => ({}),
      applePay: async () => ({ tokenize }),
    }),
  });
}

/** Stand in for the class page that opened this window, or for none. */
function setOpener(opener: { postMessage: ReturnType<typeof fn>; closed: boolean } | null) {
  Object.defineProperty(window, 'opener', {
    value: opener,
    configurable: true,
    writable: true,
  });
}

/** A reply from the class page. */
function pageSays(data: unknown): void {
  window.dispatchEvent(
    new MessageEvent('message', { origin: window.location.origin, data })
  );
}

const pagePostMessage = fn();

const meta = {
  component: ApplePayCheckout,
  title: 'Registrations/Apple Pay window',
  parameters: { layout: 'fullscreen', a11y: { disable: true } },
  beforeEach: () => {
    pagePostMessage.mockClear();
    setOpener({ postMessage: pagePostMessage, closed: false });
    // Keep the story's frame open when the window closes itself.
    const close = window.close;
    window.close = () => undefined;
    return () => {
      setOpener(null);
      window.close = close;
    };
  },
  args: {
    amountCents: 5300,
    applicationId: 'sandbox-sq0idb-placeholder',
    locationId: 'L_PLACEHOLDER',
    label: 'Wheel Throwing Basics',
    allowedOrigin: '',
    loadSquare: fakeSquare(),
  },
  render: (args) => (
    <ApplePayCheckout {...args} allowedOrigin={window.location.origin} />
  ),
} satisfies Meta<typeof ApplePayCheckout>;

export default meta;
type Story = StoryObj<typeof ApplePayCheckout>;

async function payWithApplePay(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const button = await canvas.findByRole('button', { name: 'Pay with Apple Pay' });
  await userEvent.click(button);
  return canvas;
}

/** The page charged it: only now does the window say "registered". */
export const Registered: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await payWithApplePay(canvasElement);
    await waitFor(() =>
      expect(pagePostMessage).toHaveBeenCalledWith(
        { type: APPLE_PAY_MESSAGE.token, token: TOKEN },
        window.location.origin
      )
    );
    // Apple approved, but the page has not charged yet.
    await expect(
      await canvas.findByText(/Finishing your registration/)
    ).toBeInTheDocument();
    await expect(canvas.queryByText(/registered!/)).toBeNull();
    await expect(canvas.queryByText(/Payment authorized/)).toBeNull();

    pageSays({ type: APPLE_PAY_MESSAGE.received });
    pageSays({ type: APPLE_PAY_MESSAGE.result, ok: true });
    await expect(await canvas.findByText('You’re registered!')).toBeInTheDocument();
  },
};

/** The page refused it: the window shows the page's reason, not success. */
export const PageRefuses: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await payWithApplePay(canvasElement);
    await canvas.findByText(/Finishing your registration/);
    pageSays({ type: APPLE_PAY_MESSAGE.received });
    pageSays({
      type: APPLE_PAY_MESSAGE.result,
      ok: false,
      message: 'We could not verify this browser, so your card was not charged.',
    });
    const alert = await canvas.findByRole('alert');
    await expect(alert).toHaveTextContent('your card was not charged');
    await expect(canvas.queryByText(/registered!/)).toBeNull();
  },
};

/** No class page to hand the payment to (closed, or lost by the browser). */
export const PageGone: Story = {
  beforeEach: () => setOpener(null),
  play: async ({ canvasElement }) => {
    const canvas = await payWithApplePay(canvasElement);
    const alert = await canvas.findByRole('alert');
    await expect(alert).toHaveTextContent('We couldn’t reach the class page');
    await expect(alert).toHaveTextContent('you haven’t been charged');
  },
};

/** The page never says it got the payment: nothing was charged. */
export const PageSilent: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await payWithApplePay(canvasElement);
    await canvas.findByText(/Finishing your registration/);
    await waitFor(
      () =>
        expect(canvas.getByRole('alert')).toHaveTextContent(
          'We couldn’t reach the class page'
        ),
      { timeout: 8000 }
    );
  },
};

/** The buyer closes the Apple Pay sheet: they can try again, and GA hears it. */
export const BuyerCancels: Story = {
  args: { loadSquare: fakeSquare(async () => ({ status: 'Cancel' })) },
  play: async ({ canvasElement }) => {
    const canvas = await payWithApplePay(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'Pay with Apple Pay' })
    ).toBeInTheDocument();
    await expect(pagePostMessage).toHaveBeenCalledWith(
      { type: APPLE_PAY_MESSAGE.status, step: 'cancelled' },
      window.location.origin
    );
  },
};

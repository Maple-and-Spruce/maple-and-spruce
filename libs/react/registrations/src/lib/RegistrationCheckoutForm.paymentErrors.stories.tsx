import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import {
  ALREADY_REGISTERED_MESSAGE,
  REGISTRATION_IN_PROGRESS_MESSAGE,
  type PublicClass,
} from '@maple/ts/domain';
import type {
  CalculateRegistrationCostResponse,
  CreateRegistrationResponse,
} from '@maple/ts/firebase/api-types';
import { RegistrationCheckoutForm } from './RegistrationCheckoutForm';
import { installFakeSquare } from './storybook-fake-square';

/**
 * What a family sees when paying fails.
 *
 * The message sits beside the pay button (it used to be at the top of the
 * form, off screen on a phone), and from the second failure the form says
 * something new instead of repeating itself.
 */

const publicClass: PublicClass = {
  id: 'class-wheel-101',
  name: 'Wheel Throwing Basics',
  slug: 'wheel-throwing-basics',
  description: 'Center clay and throw your first cylinders.',
  shortDescription: 'Your first pots on the wheel.',
  instructorId: 'instructor-001',
  instructorName: 'Olive Thompson',
  sessions: [{ dateTime: '2030-04-14T14:00:00.000Z' }],
  durationMinutes: 120,
  capacity: 8,
  spotsRemaining: 5,
  priceCents: 5000,
  categoryId: 'cat-pottery',
  categoryName: 'Pottery',
  skillLevel: 'beginner',
  location: 'Maple & Spruce Studio',
};

const cost: CalculateRegistrationCostResponse = {
  quantity: 1,
  pricePerItemCents: 5000,
  originalCostCents: 5000,
  discountAmountCents: 0,
  finalCostCents: 5000,
  taxRatePercent: 6,
  taxAmountCents: 300,
  totalCents: 5300,
};

const DECLINED = 'Your card was declined. Please try a different card.';

/** The server refuses the payment with a family-facing message. */
function refuse(message: string) {
  return fn(async (): Promise<CreateRegistrationResponse> => {
    throw Object.assign(new Error(message), {
      code: 'functions/invalid-argument',
    });
  });
}

const meta = {
  component: RegistrationCheckoutForm,
  title: 'Registrations/RegistrationCheckoutForm/Payment errors',
  parameters: { layout: 'padded', a11y: { disable: true } },
  beforeEach: () => installFakeSquare(),
  args: {
    publicClass,
    squareApplicationId: 'sandbox-sq0idb-placeholder',
    squareLocationId: 'L_PLACEHOLDER',
    onCalculateCost: fn(async () => cost),
    onSubmit: refuse(DECLINED),
    onSuccess: fn(),
  },
} satisfies Meta<typeof RegistrationCheckoutForm>;

export default meta;
type Story = StoryObj<typeof RegistrationCheckoutForm>;

async function fillAndPay(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const pay = await canvas.findByRole('button', { name: /Register & Pay \$53\.00/ });
  await userEvent.type(canvas.getByLabelText(/Full Name/), 'Robin Ashfield');
  await userEvent.type(
    canvas.getByLabelText(/Email Address/),
    'robin@example.com'
  );
  await userEvent.click(pay);
  return { canvas, pay };
}

/** One decline: the message is right above the pay button. */
export const Declined: Story = {
  play: async ({ canvasElement, args }) => {
    const { canvas, pay } = await fillAndPay(canvasElement);
    const alert = await canvas.findByRole('alert');
    await expect(alert).toHaveTextContent(DECLINED);
    // Beside the button, not at the top of the form.
    await expect(alert.nextElementSibling).toBe(pay);
    await expect(alert).not.toHaveTextContent('Still not going through?');
    await expect(args.onSuccess).not.toHaveBeenCalled();
  },
};

/** A second decline says what to do next. */
export const DeclinedTwice: Story = {
  play: async ({ canvasElement, args }) => {
    const { canvas, pay } = await fillAndPay(canvasElement);
    await canvas.findByRole('alert');
    await userEvent.click(pay);
    await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(canvas.getByRole('alert')).toHaveTextContent(
        'Still not going through?'
      )
    );
    // No hosted checkout was passed, so it is not offered.
    await expect(
      canvas.queryByRole('button', { name: /Square's checkout page/ })
    ).toBeNull();
  },
};

/** With the hosted checkout available, a second decline offers it. */
export const DeclinedTwiceOffersSquareCheckout: Story = {
  args: {
    // Never resolves with a URL the story would navigate to.
    onHostedCheckout: fn(() => new Promise<{ checkoutUrl: string }>(() => undefined)),
  },
  play: async ({ canvasElement, args }) => {
    const { canvas, pay } = await fillAndPay(canvasElement);
    await canvas.findByRole('alert');
    await userEvent.click(pay);
    const other = await canvas.findByRole('button', {
      name: /pay on Square's checkout page instead/,
    });
    await userEvent.click(other);
    await waitFor(() => expect(args.onHostedCheckout).toHaveBeenCalledTimes(1));
    await expect(args.onHostedCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        classId: 'class-wheel-101',
        customerEmail: 'robin@example.com',
      })
    );
  },
};

/** Paying again clears the old message while the new attempt runs. */
export const RetrySucceeds: Story = {
  play: async ({ canvasElement, args }) => {
    const submit = args.onSubmit as ReturnType<typeof fn>;
    const { canvas, pay } = await fillAndPay(canvasElement);
    await canvas.findByRole('alert');
    submit.mockImplementationOnce(
      async () =>
        ({
          registration: { pricePaidCents: 5300 },
          confirmationNumber: 'MS-TEST01',
        }) as unknown as CreateRegistrationResponse
    );
    await userEvent.click(pay);
    await waitFor(() => expect(args.onSuccess).toHaveBeenCalledTimes(1));
    await expect(canvas.queryByRole('alert')).toBeNull();
  },
};

/** The request got no answer: Firebase reports only the word "internal". */
function noAnswer() {
  return fn(async (): Promise<CreateRegistrationResponse> => {
    throw Object.assign(new Error('internal'), { code: 'functions/internal' });
  });
}

/**
 * When the payment may have gone through, the form says to check email, and
 * never suggests another card or Square's page, however often it happens.
 */
export const PaymentUnconfirmed: Story = {
  args: {
    onSubmit: noAnswer(),
    onHostedCheckout: fn(() => new Promise<{ checkoutUrl: string }>(() => undefined)),
  },
  play: async ({ canvasElement, args }) => {
    const { canvas, pay } = await fillAndPay(canvasElement);
    const alert = await canvas.findByRole('alert');
    await expect(alert).toHaveTextContent(
      'Please check your email for a confirmation before trying again.'
    );
    await expect(alert).not.toHaveTextContent('internal');
    await userEvent.click(pay);
    await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(2));
    await expect(await canvas.findByRole('alert')).not.toHaveTextContent(
      'Still not going through?'
    );
    await expect(
      canvas.queryByRole('button', { name: /Square's checkout page/ })
    ).toBeNull();
  },
};

/**
 * The email is already registered for this class. The form says so, offers
 * no card advice, and only sends a second registration once the buyer
 * chooses Register again and then pays.
 */
export const AlreadyRegistered: Story = {
  args: { onSubmit: refuse(ALREADY_REGISTERED_MESSAGE) },
  play: async ({ canvasElement, args }) => {
    const submit = args.onSubmit as ReturnType<typeof fn>;
    const { canvas, pay } = await fillAndPay(canvasElement);
    const alert = await canvas.findByRole('alert');
    await expect(alert).toHaveTextContent('already registered for this class');
    await expect(submit).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ registerAgain: true })
    );

    // Pressing pay again without choosing still does not register again.
    await userEvent.click(pay);
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    await expect(await canvas.findByRole('alert')).not.toHaveTextContent(
      'Still not going through?'
    );
    await expect(submit).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ registerAgain: true })
    );

    await userEvent.click(
      await canvas.findByRole('button', { name: 'Register again' })
    );
    await expect(canvas.queryByRole('alert')).toBeNull();
    await expect(await canvas.findByRole('status')).toHaveTextContent(
      'second registration and a second charge'
    );

    submit.mockImplementationOnce(
      async () =>
        ({
          registration: { pricePaidCents: 5300 },
          confirmationNumber: 'MS-TEST02',
        }) as unknown as CreateRegistrationResponse
    );
    await userEvent.click(pay);
    await waitFor(() => expect(args.onSuccess).toHaveBeenCalledTimes(1));
    await expect(submit).toHaveBeenLastCalledWith(
      expect.objectContaining({ registerAgain: true })
    );
  },
};

/** Changing the email drops the choice to register again. */
export const RegisterAgainResetsOnNewEmail: Story = {
  args: { onSubmit: refuse(ALREADY_REGISTERED_MESSAGE) },
  play: async ({ canvasElement, args }) => {
    const submit = args.onSubmit as ReturnType<typeof fn>;
    const { canvas, pay } = await fillAndPay(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Register again' })
    );
    await userEvent.type(canvas.getByLabelText(/Email Address/), 'x');
    await expect(canvas.queryByRole('status')).toBeNull();
    await userEvent.click(pay);
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    await expect(submit).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ registerAgain: true })
    );
  },
};

/**
 * A payment by this email is still going through. There is no way past it
 * and no suggestion of another card or Square's page.
 */
export const RegistrationInProgress: Story = {
  args: {
    onSubmit: refuse(REGISTRATION_IN_PROGRESS_MESSAGE),
    onHostedCheckout: fn(() => new Promise<{ checkoutUrl: string }>(() => undefined)),
  },
  play: async ({ canvasElement, args }) => {
    const { canvas, pay } = await fillAndPay(canvasElement);
    const alert = await canvas.findByRole('alert');
    await expect(alert).toHaveTextContent('still going through');
    await userEvent.click(pay);
    await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(2));
    const again = await canvas.findByRole('alert');
    await expect(again).not.toHaveTextContent('Still not going through?');
    await expect(
      canvas.queryByRole('button', { name: 'Register again' })
    ).toBeNull();
    await expect(
      canvas.queryByRole('button', { name: /Square's checkout page/ })
    ).toBeNull();
  },
};

/**
 * The server turned the payment away because the page could not prove it is
 * a real browser (App Check). This is the reply a family in Facebook's
 * built-in browser got: a 401 the SDK reports as `functions/unauthenticated`.
 */
function verificationRefused() {
  return fn(async (): Promise<CreateRegistrationResponse> => {
    throw Object.assign(
      new Error(
        'We could not verify this request. Please refresh the page and try again.'
      ),
      { code: 'functions/unauthenticated' }
    );
  });
}

/**
 * Refused by App Check: on the first failure, the form says nothing was
 * charged and offers Square's checkout page, which does not need the check.
 */
export const VerificationRefusedOffersSquareCheckout: Story = {
  args: {
    onSubmit: verificationRefused(),
    onHostedCheckout: fn(() => new Promise<{ checkoutUrl: string }>(() => undefined)),
  },
  play: async ({ canvasElement, args }) => {
    const { canvas } = await fillAndPay(canvasElement);
    const alert = await canvas.findByRole('alert');
    await expect(alert).toHaveTextContent('your card was not charged');
    // Refreshing does not help in an in-app browser, so it is not suggested.
    await expect(alert).not.toHaveTextContent(/refresh/i);
    await expect(alert).not.toHaveTextContent('Still not going through?');
    const hosted = await canvas.findByRole('button', {
      name: /Continue to secure checkout/,
    });
    await userEvent.click(hosted);
    await waitFor(() => expect(args.onHostedCheckout).toHaveBeenCalledTimes(1));
    await expect(args.onHostedCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        classId: 'class-wheel-101',
        customerEmail: 'robin@example.com',
        customerName: 'Robin Ashfield',
      })
    );
  },
};

/** Without a hosted checkout to offer, point the family at their own browser. */
export const VerificationRefusedWithoutSquareCheckout: Story = {
  args: { onSubmit: verificationRefused() },
  play: async ({ canvasElement }) => {
    const { canvas } = await fillAndPay(canvasElement);
    const alert = await canvas.findByRole('alert');
    await expect(alert).toHaveTextContent('your card was not charged');
    await expect(alert).toHaveTextContent('open it in Safari or Chrome');
    await expect(
      canvas.queryByRole('button', { name: /Continue to secure checkout/ })
    ).toBeNull();
  },
};

/**
 * The Apple Pay window hands the page a token, and the page must tell it how
 * paying went. A same-origin iframe stands in for the window: its
 * `contentWindow` is the message's `source`, and what the page posts back to
 * it is collected.
 */
function fakeApplePayWindow(canvasElement: HTMLElement) {
  const frame = document.createElement('iframe');
  frame.style.display = 'none';
  canvasElement.appendChild(frame);
  const replies: unknown[] = [];
  const win = frame.contentWindow as Window;
  win.addEventListener('message', (event) => replies.push(event.data));
  return {
    replies,
    sendToken(token = 'cnon:apple-pay-story') {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: win,
          data: { type: 'APPLE_PAY_TOKEN', token },
        })
      );
    },
  };
}

async function fillOnly(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await canvas.findByRole('button', { name: /Register & Pay \$53\.00/ });
  await userEvent.type(canvas.getByLabelText(/Full Name/), 'Robin Ashfield');
  await userEvent.type(
    canvas.getByLabelText(/Email Address/),
    'robin@example.com'
  );
  return canvas;
}

const applePayArgs = {
  showDigitalWallets: true,
  applePayCheckoutUrl: `${window.location.origin}/apple-pay-checkout`,
};

/** Apple approved, but the form is not filled in: say so, here and in the window. */
export const ApplePayFormIncomplete: Story = {
  args: { ...applePayArgs },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('button', { name: /Register & Pay/ });
    const applePay = fakeApplePayWindow(canvasElement);
    applePay.sendToken();
    const alert = await canvas.findByRole('alert');
    await expect(alert).toHaveTextContent('Please complete all required fields');
    await waitFor(() =>
      expect(applePay.replies).toEqual([
        { type: 'APPLE_PAY_RECEIVED' },
        {
          type: 'APPLE_PAY_RESULT',
          ok: false,
          message: 'Please complete all required fields and agreements before paying.',
        },
      ])
    );
    await expect(args.onSubmit).not.toHaveBeenCalled();
  },
};

/** The server refuses the Apple Pay payment: the window hears why, not "paid". */
export const ApplePayRefusedByServer: Story = {
  args: {
    ...applePayArgs,
    onSubmit: verificationRefused(),
    onHostedCheckout: fn(() => new Promise<{ checkoutUrl: string }>(() => undefined)),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = await fillOnly(canvasElement);
    const applePay = fakeApplePayWindow(canvasElement);
    applePay.sendToken();
    await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(1));
    await expect(args.onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentNonce: 'cnon:apple-pay-story',
        paymentMethod: 'apple_pay',
      })
    );
    await waitFor(() =>
      expect(applePay.replies).toContainEqual({
        type: 'APPLE_PAY_RESULT',
        ok: false,
        message: 'We could not verify this browser, so your card was not charged.',
      })
    );
    // And the page offers Square's checkout page.
    await expect(
      await canvas.findByRole('button', { name: /Continue to secure checkout/ })
    ).toBeInTheDocument();
  },
};

/** Paid: the window is told it went through, and the card form records Apple Pay. */
export const ApplePayRegistered: Story = {
  args: {
    ...applePayArgs,
    onSubmit: fn(
      async () =>
        ({
          registration: { pricePaidCents: 5300 },
          confirmationNumber: 'MS-TEST02',
        }) as unknown as CreateRegistrationResponse
    ),
  },
  play: async ({ canvasElement, args }) => {
    await fillOnly(canvasElement);
    const applePay = fakeApplePayWindow(canvasElement);
    applePay.sendToken();
    await waitFor(() => expect(args.onSuccess).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(applePay.replies).toEqual([
        { type: 'APPLE_PAY_RECEIVED' },
        { type: 'APPLE_PAY_RESULT', ok: true },
      ])
    );
  },
};

/** A card payment says it was a card. */
export const CardPaymentRecordsMethod: Story = {
  args: {
    onSubmit: fn(
      async () =>
        ({
          registration: { pricePaidCents: 5300 },
          confirmationNumber: 'MS-TEST03',
        }) as unknown as CreateRegistrationResponse
    ),
  },
  play: async ({ canvasElement, args }) => {
    await fillAndPay(canvasElement);
    await waitFor(() =>
      expect(args.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ paymentMethod: 'card' })
      )
    );
  },
};

/**
 * The bot check is tried when the form opens. A browser that cannot pass it
 * (Facebook's or Instagram's built-in browser) would be refused at pay, so the
 * form leads with Square's checkout page instead: no card box, no error, no
 * pay button that would fail.
 */
export const UnverifiedBrowserLeadsWithSquareCheckout: Story = {
  args: {
    checkBrowserVerification: fn(async () => false),
    onPreviewGiftCard: fn(),
    onHostedCheckout: fn(() => new Promise<{ checkoutUrl: string }>(() => undefined)),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const hosted = await canvas.findByRole('button', {
      name: /Continue to secure checkout — \$53\.00/,
    });
    await expect(args.checkBrowserVerification).toHaveBeenCalledTimes(1);
    await expect(
      canvas.queryByRole('button', { name: /Register & Pay/ })
    ).toBeNull();
    await expect(canvas.queryByRole('alert')).toBeNull();
    // The hosted page takes no gift card, so say where one can be used.
    await expect(
      canvas.getByText(/Paying with a gift card\? Open this page in Safari or Chrome/)
    ).toBeInTheDocument();

    await userEvent.type(canvas.getByLabelText(/Full Name/), 'Robin Ashfield');
    await userEvent.type(
      canvas.getByLabelText(/Email Address/),
      'robin@example.com'
    );
    await userEvent.click(hosted);
    await waitFor(() => expect(args.onHostedCheckout).toHaveBeenCalledTimes(1));
    await expect(args.onHostedCheckout).toHaveBeenCalledWith(
      expect.objectContaining({
        classId: 'class-wheel-101',
        customerEmail: 'robin@example.com',
      })
    );
    await expect(args.onSubmit).not.toHaveBeenCalled();
  },
};

/** A browser that passes keeps the card form, with no hosted button. */
export const VerifiedBrowserKeepsCardForm: Story = {
  args: {
    checkBrowserVerification: fn(async () => true),
    onHostedCheckout: fn(() => new Promise<{ checkoutUrl: string }>(() => undefined)),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('button', { name: /Register & Pay \$53\.00/ });
    await waitFor(() =>
      expect(args.checkBrowserVerification).toHaveBeenCalledTimes(1)
    );
    await expect(
      canvas.queryByRole('button', { name: /Continue to secure checkout/ })
    ).toBeNull();
  },
};

/**
 * Until the check answers, the card form is shown as usual: a slow reCAPTCHA
 * must not hold up a buyer whose browser is fine.
 */
export const CheckStillRunningKeepsCardForm: Story = {
  args: {
    checkBrowserVerification: fn(() => new Promise<boolean>(() => undefined)),
    onHostedCheckout: fn(() => new Promise<{ checkoutUrl: string }>(() => undefined)),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('button', { name: /Register & Pay \$53\.00/ });
    await expect(
      canvas.queryByRole('button', { name: /Continue to secure checkout/ })
    ).toBeNull();
  },
};

/**
 * With no hosted checkout to send them to, the card form stays; a refusal at
 * pay then says to open the page in Safari or Chrome (see above).
 */
export const UnverifiedBrowserWithoutSquareCheckout: Story = {
  args: { checkBrowserVerification: fn(async () => false) },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('button', { name: /Register & Pay \$53\.00/ });
    await waitFor(() =>
      expect(args.checkBrowserVerification).toHaveBeenCalledTimes(1)
    );
    await expect(
      canvas.queryByRole('button', { name: /Continue to secure checkout/ })
    ).toBeNull();
  },
};

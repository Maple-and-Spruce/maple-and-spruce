// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, type ComponentProps, type ReactNode } from 'react';
import type { PublicClass } from '@maple/ts/domain';
import type {
  CalculateRegistrationCostResponse,
  CreateRegistrationResponse,
} from '@maple/ts/firebase/api-types';

/**
 * The full layout never takes a payment for an order the price on screen is
 * not for. The server charges for the people and code it is sent, and does not
 * compare that with the price shown, so the form has to. The short layout has
 * the same tests in `RegistrationCheckoutForm.short.spec.tsx`.
 */

let failCardForm: (() => void) | undefined;
let beforeGooglePay: (() => boolean) | undefined;
let approveGooglePay: ((token: string) => void) | undefined;
let tokenize: () => Promise<{ nonce: string }>;

vi.mock('./SquareCardForm', () => ({
  WALLET_BUTTON_HEIGHT: 48,
  WALLET_BUTTON_RADIUS: 8,
  SquareCardForm: (props: {
    onReady?: () => void;
    onInitError?: () => void;
    onTokenizeRef: (fn: () => Promise<{ nonce: string }>) => void;
    beforeDigitalWallet?: () => boolean;
    onDigitalWalletToken?: (token: string) => void;
    afterCardContent?: ReactNode;
  }) => {
    beforeGooglePay = props.beforeDigitalWallet;
    approveGooglePay = props.onDigitalWalletToken;
    failCardForm = props.onInitError;
    useEffect(() => {
      props.onTokenizeRef(() => tokenize());
      props.onReady?.();
      // oxlint-disable-next-line react/exhaustive-deps
    }, []);
    return <div>{props.afterCardContent}</div>;
  },
}));

import { RegistrationCheckoutForm } from './RegistrationCheckoutForm';

type FormProps = ComponentProps<typeof RegistrationCheckoutForm>;

const publicClass = {
  id: 'class-1',
  name: 'Test Class',
  sessions: [{ dateTime: '2099-06-15T14:00:00.000Z' }],
  durationMinutes: 60,
  capacity: 10,
  spotsRemaining: 5,
  priceCents: 5000,
  skillLevel: 'all-levels',
} as unknown as PublicClass;

/** Like the server: SAVE10, exactly, is 10% off. Any other code is ignored. */
function price(
  quantity: number,
  code?: string
): CalculateRegistrationCostResponse {
  const original = 5000 * quantity;
  const discount = code === 'SAVE10' ? original / 10 : 0;
  return {
    quantity,
    pricePerItemCents: 5000,
    originalCostCents: original,
    discountAmountCents: discount,
    finalCostCents: original - discount,
    taxRatePercent: 0,
    taxAmountCents: 0,
    totalCents: original - discount,
    ...(discount ? { discountDescription: '10% off' } : {}),
  };
}

/** The form, filled in, with price requests answered by hand in any order. */
async function renderForm(props: Partial<FormProps> = {}) {
  const pending: { ok: () => void; fail: () => void }[] = [];
  const onCalculateCost = vi.fn(
    (_id: string, quantity: number, code?: string) =>
      new Promise<CalculateRegistrationCostResponse>((resolve, reject) => {
        pending.push({
          ok: () => resolve(price(quantity, code)),
          fail: () => reject(new Error('offline')),
        });
      })
  );
  const onSubmit = vi.fn(
    async (_data: Parameters<FormProps['onSubmit']>[0]) =>
      ({
        registration: { pricePaidCents: 5000 },
        confirmationNumber: 'MS-TEST01',
      }) as unknown as CreateRegistrationResponse
  );
  const onHostedCheckout = vi.fn(
    (_data: Parameters<NonNullable<FormProps['onHostedCheckout']>>[0]) =>
      new Promise<{ checkoutUrl: string }>(() => undefined)
  );
  render(
    <RegistrationCheckoutForm
      publicClass={publicClass}
      squareApplicationId="test-app"
      squareLocationId="test-loc"
      applePayCheckoutUrl="https://business.example.com/apple-pay-checkout"
      showDigitalWallets
      onCalculateCost={onCalculateCost}
      onSubmit={onSubmit}
      onHostedCheckout={onHostedCheckout}
      onSuccess={vi.fn()}
      {...props}
    />
  );
  fireEvent.change(screen.getByLabelText(/Full Name/), {
    target: { value: 'Olive Thompson' },
  });
  fireEvent.change(screen.getByLabelText(/Email Address/), {
    target: { value: 'olive@example.com' },
  });
  const answer = (index: number, how: 'ok' | 'fail' = 'ok'): Promise<void> =>
    act(async () => pending[index][how]());
  return { answer, onCalculateCost, onSubmit, onHostedCheckout };
}

const button = (name: string | RegExp): HTMLElement =>
  screen.getByRole('button', { name });
const applePay = (): HTMLElement => button(/Pay with Apple Pay/);
const addPerson = (): Promise<void> =>
  userEvent.click(button('Add another person'));
const codeBox = (): HTMLElement => screen.getByLabelText(/Enter code/);
const typeCode = (value: string): void => {
  fireEvent.change(codeBox(), { target: { value } });
};
const googlePayOpens = (): boolean | undefined => {
  let opens: boolean | undefined;
  act(() => {
    opens = beforeGooglePay?.();
  });
  return opens;
};

const openWindow = vi.fn((_url?: string | URL) => ({}) as Window);

beforeEach(() => {
  vi.clearAllMocks();
  tokenize = async () => ({ nonce: 'test-nonce' });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.stubGlobal('open', openWindow);
  vi.stubGlobal('ApplePaySession', { canMakePayments: () => true });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('full form: never pays a price that is not on the button', () => {
  it('ignores an old answer that lands after a newer one', async () => {
    const { answer, onSubmit } = await renderForm();
    await answer(0);
    await addPerson();
    await addPerson();
    await answer(2);
    await answer(1);

    expect(screen.getByText('3 x $50.00')).toBeInTheDocument();
    await userEvent.click(button('Register & Pay $150.00'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].quantity).toBe(3);
  });

  it('is still updating when only the older answer has landed', async () => {
    const { answer } = await renderForm();
    await answer(0);
    await addPerson();
    await addPerson();
    await answer(1);
    expect(button('Updating price…')).toBeDisabled();
    await answer(2);
    expect(button('Register & Pay $150.00')).toBeEnabled();
  });

  it('takes no card, Apple Pay or Google Pay while the price is loading', async () => {
    const { answer, onSubmit } = await renderForm();
    await answer(0);
    expect(googlePayOpens()).toBe(true);
    await addPerson();

    expect(button('Updating price…')).toBeDisabled();
    expect(applePay()).toBeDisabled();
    expect(googlePayOpens()).toBe(false);

    await answer(1);
    expect(googlePayOpens()).toBe(true);
    await userEvent.click(applePay());
    expect(String(openWindow.mock.calls[0][0])).toContain('amount=10000&');
    await userEvent.click(button('Register & Pay $100.00'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].quantity).toBe(2);
  });

  it('does not send anyone to hosted checkout while the price is loading', async () => {
    const { answer, onHostedCheckout } = await renderForm();
    act(() => failCardForm?.());
    await answer(0);
    await addPerson();
    expect(button('Updating price…')).toBeDisabled();

    await answer(1);
    await userEvent.click(button('Continue to secure checkout — $100.00 →'));
    expect(onHostedCheckout).toHaveBeenCalledTimes(1);
    expect(onHostedCheckout.mock.calls[0][0].quantity).toBe(2);
  });

  it('says the price could not load, and asks again instead of paying', async () => {
    const { answer, onCalculateCost, onSubmit } = await renderForm();
    await answer(0);
    await addPerson();
    await answer(1, 'fail');

    expect(screen.getByRole('alert')).toHaveTextContent(
      "We couldn't load the price"
    );
    // The old total is gone.
    expect(screen.queryByText('Cost Summary')).toBeNull();

    // Each way to pay asks for the price again and takes no payment.
    await userEvent.click(button('Update price'));
    expect(onCalculateCost).toHaveBeenCalledTimes(3);
    await answer(2, 'fail');
    await userEvent.click(applePay());
    expect(onCalculateCost).toHaveBeenCalledTimes(4);
    await answer(3, 'fail');
    expect(googlePayOpens()).toBe(false);
    expect(onCalculateCost).toHaveBeenCalledTimes(5);
    await answer(4, 'fail');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();

    await userEvent.click(button('Try again'));
    await answer(5);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(button('Register & Pay $100.00')).toBeEnabled();
  });

  it('asks hosted checkout for the price again after it could not load', async () => {
    const { answer, onHostedCheckout } = await renderForm();
    act(() => failCardForm?.());
    await answer(0, 'fail');
    await userEvent.click(button('Update price'));
    expect(onHostedCheckout).not.toHaveBeenCalled();
    await answer(1);
    await userEvent.click(button('Continue to secure checkout — $50.00 →'));
    expect(onHostedCheckout).toHaveBeenCalledTimes(1);
  });

  it('prices a code that was typed and never applied before paying', async () => {
    const { answer, onCalculateCost, onSubmit } = await renderForm();
    await answer(0);
    typeCode('save10');
    expect(googlePayOpens()).toBe(false);
    expect(onCalculateCost).toHaveBeenLastCalledWith('class-1', 1, 'SAVE10');
    await answer(1);

    expect(screen.getByText('10% off applied!')).toBeInTheDocument();
    await userEvent.click(button('Register & Pay $45.00'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].discountCode).toBe('SAVE10');
  });

  it('prices a code edited after Apply when the box is left', async () => {
    const { answer, onCalculateCost } = await renderForm();
    await answer(0);
    typeCode('save10');
    await userEvent.click(button('Apply'));
    await answer(1);
    expect(button('Register & Pay $45.00')).toBeEnabled();

    typeCode('');
    // The discount no longer goes with this order.
    expect(screen.queryByText('10% off applied!')).toBeNull();
    expect(button('Update price')).toBeEnabled();
    fireEvent.blur(codeBox());
    expect(onCalculateCost).toHaveBeenLastCalledWith('class-1', 1, undefined);
    await answer(2);
    expect(button('Register & Pay $50.00')).toBeEnabled();
  });

  it('prices the same code it submits, without stray spaces', async () => {
    const { answer, onCalculateCost } = await renderForm();
    await answer(0);
    typeCode('save10 ');
    await addPerson();
    expect(onCalculateCost).toHaveBeenLastCalledWith('class-1', 2, 'SAVE10');
    await answer(1);
    expect(button('Register & Pay $90.00')).toBeEnabled();
  });

  it('keeps the order still while the payment is being sent', async () => {
    tokenize = () => new Promise(() => undefined);
    const { answer } = await renderForm();
    await answer(0);
    typeCode('save10');
    await addPerson();
    await answer(1);
    await userEvent.click(button('Register & Pay $90.00'));

    expect(button('Processing...')).toBeDisabled();
    expect(button('Add another person')).toBeDisabled();
    expect(button('Remove additional person 1')).toBeDisabled();
    expect(codeBox()).toBeDisabled();
    expect(button('Apply')).toBeDisabled();
  });

  it('still says what is missing when the price is out of date too', async () => {
    const { answer, onSubmit } = await renderForm();
    await answer(0);
    fireEvent.change(screen.getByLabelText(/Full Name/), {
      target: { value: '' },
    });
    typeCode('save10');
    await userEvent.click(button('Update price'));
    expect(screen.getByText(/name is required/i)).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

/** The page can still be edited while a wallet's own window is open. */
describe('full form: a wallet payment is only for the amount approved', () => {
  const changed = /Your order changed .* nothing was charged/;

  /** The Apple Pay window says the buyer approved; returns what it is told. */
  async function approveApplePay() {
    const reply = vi.fn();
    const event = new MessageEvent('message', {
      origin: 'https://business.example.com',
      data: { type: 'APPLE_PAY_TOKEN', token: 'apple-nonce' },
    });
    Object.defineProperty(event, 'source', { value: { postMessage: reply } });
    await act(async () => {
      window.dispatchEvent(event);
    });
    return reply;
  }

  it('takes Apple Pay when nothing changed', async () => {
    const { answer, onSubmit } = await renderForm();
    await answer(0);
    await userEvent.click(applePay());
    await approveApplePay();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      quantity: 1,
      paymentNonce: 'apple-nonce',
      paymentMethod: 'apple_pay',
    });
  });

  it('refuses Apple Pay when someone was added after the window opened', async () => {
    const { answer, onSubmit } = await renderForm();
    await answer(0);
    await userEvent.click(applePay());
    await addPerson();
    await answer(1);

    const reply = await approveApplePay();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(changed);
    // The window says so too, instead of "registered".
    expect(reply).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: 'APPLE_PAY_RESULT',
        ok: false,
        message: expect.stringMatching(changed),
      }),
      'https://business.example.com'
    );

    // Starting again approves the new amount.
    await userEvent.click(applePay());
    expect(String(openWindow.mock.calls[1][0])).toContain('amount=10000&');
    await approveApplePay();
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].quantity).toBe(2);
  });

  it('refuses Apple Pay while the changed order is still being priced', async () => {
    const { answer, onSubmit } = await renderForm();
    await answer(0);
    await userEvent.click(applePay());
    await addPerson();
    await approveApplePay();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('refuses Apple Pay when a code was typed and never priced', async () => {
    const { answer, onSubmit } = await renderForm();
    await answer(0);
    await userEvent.click(applePay());
    typeCode('save10');
    await approveApplePay();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('takes Apple Pay when the order was changed and changed back', async () => {
    const { answer, onSubmit } = await renderForm();
    await answer(0);
    await userEvent.click(applePay());
    await addPerson();
    await answer(1);
    await userEvent.click(button('Remove additional person 1'));
    await answer(2);
    await approveApplePay();
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('refuses Google Pay when someone was added while it was open', async () => {
    const { answer, onSubmit } = await renderForm();
    await answer(0);
    expect(googlePayOpens()).toBe(true);
    await addPerson();
    await answer(1);
    await act(async () => approveGooglePay?.('google-nonce'));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(changed);

    expect(googlePayOpens()).toBe(true);
    await act(async () => approveGooglePay?.('google-nonce'));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0][0].quantity).toBe(2);
  });
});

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
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, type ComponentProps, type ReactNode } from 'react';
import type { PublicClass } from '@maple/ts/domain';
import type {
  CalculateRegistrationCostResponse,
  CreateRegistrationResponse,
} from '@maple/ts/firebase/api-types';

/**
 * The short layout. What is tested here is what differs from today's form:
 * what is shown, going to a missing answer, and never paying a stale price.
 * The parity tests at the top answer the same questions in both layouts and
 * require the same data to be sent.
 */

vi.mock('@maple/react/agreements', () => ({
  SigningForm: ({
    onSubmit,
  }: {
    onSubmit: (data: Record<string, unknown>) => Promise<void>;
  }) => (
    <button
      onClick={() =>
        onSubmit({
          signatureData: 'data:image/png;base64,mock',
          printedName: 'Olive Thompson',
          isMinor: false,
        })
      }
    >
      Sign
    </button>
  ),
}));

let failCardForm: (() => void) | undefined;
let beforeGooglePay: (() => boolean) | undefined;

vi.mock('./SquareCardForm', () => ({
  WALLET_BUTTON_HEIGHT: 48,
  WALLET_BUTTON_RADIUS: 8,
  SquareCardForm: (props: {
    onReady?: () => void;
    onInitError?: () => void;
    onTokenizeRef: (fn: () => Promise<{ nonce: string }>) => void;
    beforeDigitalWallet?: () => boolean;
    afterCardContent?: ReactNode;
  }) => {
    beforeGooglePay = props.beforeDigitalWallet;
    failCardForm = props.onInitError;
    useEffect(() => {
      props.onTokenizeRef(async () => ({ nonce: 'test-nonce' }));
      props.onReady?.();
      // oxlint-disable-next-line react/exhaustive-deps
    }, []);
    return <div>{props.afterCardContent}</div>;
  },
}));

import { RegistrationCheckoutForm } from './RegistrationCheckoutForm';

type FormProps = ComponentProps<typeof RegistrationCheckoutForm>;
type Layout = NonNullable<FormProps['layout']>;

const seatsClass = {
  id: 'class-1',
  name: 'Test Class',
  sessions: [{ dateTime: '2099-06-15T14:00:00.000Z' }],
  durationMinutes: 60,
  capacity: 10,
  spotsRemaining: 3,
  priceCents: 5000,
  skillLevel: 'all-levels',
} as unknown as PublicClass;

const hoursClass = {
  ...seatsClass,
  id: 'class-hours',
  format: 'privateHours',
  capacity: 12,
  sessions: [
    { dateTime: '2099-12-05T15:00:00.000Z' },
    { dateTime: '2099-12-05T18:00:00.000Z' },
  ],
  bookedSlotStarts: [],
} as unknown as PublicClass;

const waiver = {
  templateId: 'waiver-1',
  templateName: 'Studio waiver',
  sections: [],
  supportsMinor: false,
};

/** Like the server: SAVE10 is 10% off, any other code is ignored. */
function price(
  quantity: number,
  code?: string
): CalculateRegistrationCostResponse {
  const original = 5000 * quantity;
  const discount = code === 'SAVE10' ? original / 10 : 0;
  const final = original - discount;
  return {
    quantity,
    pricePerItemCents: 5000,
    originalCostCents: original,
    discountAmountCents: discount,
    finalCostCents: final,
    taxRatePercent: 6,
    taxAmountCents: final * 0.06,
    totalCents: final * 1.06,
    ...(discount ? { discountDescription: '10% off' } : {}),
  };
}

function renderForm(layout: Layout, props: Partial<FormProps> = {}) {
  const onSubmit = vi.fn(
    async (_data: Parameters<FormProps['onSubmit']>[0]) =>
      ({
        registration: { pricePaidCents: 5300 },
        confirmationNumber: 'MS-TEST01',
      }) as unknown as CreateRegistrationResponse
  );
  const onSuccess = vi.fn();
  const onCalculateCost = vi.fn(async (_id: string, q: number, code?: string) =>
    price(q, code)
  );
  render(
    <RegistrationCheckoutForm
      publicClass={seatsClass}
      squareApplicationId="test-app"
      squareLocationId="test-loc"
      onCalculateCost={onCalculateCost}
      onSubmit={onSubmit}
      onSuccess={onSuccess}
      layout={layout}
      {...props}
    />
  );
  return { onSubmit, onSuccess, onCalculateCost };
}

const set = (label: string | RegExp, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};
const click = (name: string | RegExp): Promise<void> =>
  userEvent.click(screen.getByRole('button', { name }));
const payButton = (name: string | RegExp = /^Pay \$/): Promise<HTMLElement> =>
  screen.findByRole('button', { name });

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

/** The same answers, given the way each layout asks for them. */
const answer: Record<Layout, () => Promise<void>> = {
  full: async () => {
    set(/Full Name/, ' Olive Thompson ');
    set(/Email Address/, 'olive@example.com');
    await userEvent.click(screen.getByRole('checkbox', { name: /Add me to your mailing list/ }));
    set(/Phone Number/, '3045550123');
    set(/Notes/, 'Left handed');
    await click('Add another person');
    await click('Add another person');
    await userEvent.click(screen.getAllByRole('button', { name: 'Update name' })[0]);
    set('Name', 'Test Friend');
    await userEvent.click(screen.getAllByRole('checkbox', { name: /confirmation email/ })[0]);
    set(/Their email address/, 'friend@example.com');
    set(/Enter code/, 'save10');
    await click('Apply');
  },
  short: async () => {
    set('Name', ' Olive Thompson ');
    set('Email', 'olive@example.com');
    await userEvent.click(screen.getByRole('checkbox', { name: /Add me to your mailing list/ }));
    await click('One more person');
    await click('One more person');
    await click(/Add their names/);
    set('Person 2 name', 'Test Friend');
    set('Person 2 email', 'friend@example.com');
    await click(/Add a discount code/);
    set(/Phone/, '3045550123');
    set(/Note/, 'Left handed');
    set('Discount code', 'save10');
    await click('Apply');
  },
};

const payName: Record<Layout, RegExp> = {
  full: /Register & Pay \$143\.10/,
  short: /^Pay \$143\.10$/,
};

describe('both layouts send the same data', () => {
  async function submitted(layout: Layout) {
    const { onSubmit, onSuccess } = renderForm(layout, {
      requiredAgreements: [waiver],
    });
    await answer[layout]();
    await click('Sign');
    await userEvent.click(await payButton(payName[layout]));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    cleanup();
    return { sent: onSubmit.mock.calls, told: onSuccess.mock.calls };
  }

  it('paying by card, with every question answered', async () => {
    const full = await submitted('full');
    const short = await submitted('short');
    expect(short).toEqual(full);
    // Not just equal: the right data.
    expect(short.sent[0][0]).toEqual({
      classId: 'class-1',
      customerName: 'Olive Thompson',
      customerEmail: 'olive@example.com',
      customerPhone: '(304) 555-0123',
      marketingOptIn: true,
      textReminderOptIn: false,
      textReviewOptIn: false,
      quantity: 3,
      additionalAttendees: [
        { name: 'Test Friend', email: 'friend@example.com' },
        { name: undefined, email: undefined },
      ],
      discountCode: 'SAVE10',
      notes: 'Left handed',
      paymentNonce: 'test-nonce',
      paymentMethod: 'card',
      agreements: [expect.objectContaining({ templateId: 'waiver-1' })],
    });
  });

  it('paying by card, with only a name and email', async () => {
    const minimal = async (layout: Layout) => {
      const { onSubmit } = renderForm(layout);
      set(layout === 'full' ? /Full Name/ : 'Name', 'Olive Thompson');
      set(layout === 'full' ? /Email Address/ : 'Email', 'olive@example.com');
      await userEvent.click(await payButton(/Pay \$53\.00/));
      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      cleanup();
      return onSubmit.mock.calls[0][0];
    };
    const full = await minimal('full');
    expect(Object.entries(await minimal('short'))).toEqual(Object.entries(full));
  });

  it("paying on Square's checkout page", async () => {
    const hosted = async (layout: Layout) => {
      const onHostedCheckout = vi.fn(
        () => new Promise<{ checkoutUrl: string }>(() => undefined)
      );
      renderForm(layout, { onHostedCheckout });
      act(() => failCardForm?.());
      await answer[layout]();
      await waitFor(() =>
        expect(screen.getAllByText(/10% off/).length).toBeGreaterThan(0)
      );
      await click(/Continue to secure checkout/);
      await waitFor(() => expect(onHostedCheckout).toHaveBeenCalledTimes(1));
      cleanup();
      return onHostedCheckout.mock.calls;
    };
    const full = await hosted('full');
    expect(await hosted('short')).toEqual(full);
  });

  it('booking a private hour', async () => {
    const book = async (layout: Layout) => {
      const { onSubmit } = renderForm(layout, { publicClass: hoursClass });
      await click(/1:00–2:00 PM/);
      set(layout === 'full' ? /People, up to 12/ : /How many in your group/, '8');
      set(layout === 'full' ? /Full Name/ : 'Name', 'Olive Thompson');
      set(layout === 'full' ? /Email Address/ : 'Email', 'olive@example.com');
      await userEvent.click(await payButton(/Pay \$53\.00/));
      await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
      cleanup();
      return onSubmit.mock.calls[0][0];
    };
    const full = await book('full');
    const short = await book('short');
    expect(short).toEqual(full);
    expect(short).toMatchObject({
      slotStart: '2099-12-05T18:00:00.000Z',
      groupSize: 8,
      quantity: 1,
    });
  });
});

describe('short form: what it asks', () => {
  it('starts with name, email and people, and the rest behind a link', async () => {
    renderForm('short');
    expect(screen.getByLabelText('Name')).toHaveAttribute('autocomplete', 'name');
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'email');
    expect(screen.getByRole('group', { name: 'How many people?' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Discount code')).toBeNull();
    expect(screen.queryByRole('button', { name: /Add their names/ })).toBeNull();

    const more = screen.getByRole('button', { name: /Add a discount code/ });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(more);
    expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText('Discount code')).toBeInTheDocument();
    expect(screen.getByLabelText(/Phone/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Note/)).toBeInTheDocument();
  });

  it('offers to fix a mistyped email domain and applies it on click', () => {
    renderForm('short');
    // Built at runtime so no real-looking address sits in the source.
    const typed = ['robin', 'gnail.com'].join('@');
    const fixed = ['robin', 'gmail.com'].join('@');
    const field = screen.getByLabelText('Email');

    expect(screen.queryByTestId('email-typo-hint')).toBeNull();
    fireEvent.change(field, { target: { value: typed } });
    expect(screen.getByTestId('email-typo-hint')).toHaveTextContent(
      `Did you mean ${fixed}?`
    );

    fireEvent.click(screen.getByRole('button', { name: fixed }));
    expect(field).toHaveValue(fixed);
    expect(screen.queryByTestId('email-typo-hint')).toBeNull();
  });

  it('counts between one person and the open seats', async () => {
    const { onCalculateCost } = renderForm('short');
    const fewer = screen.getByRole('button', { name: 'One fewer person' });
    const more = screen.getByRole('button', { name: 'One more person' });
    expect(fewer).toBeDisabled();
    await userEvent.click(more);
    await userEvent.click(more);
    expect(screen.getByTestId('people-count')).toHaveTextContent('3');
    expect(more).toBeDisabled();
    expect(screen.getByText('Only 3 seats left.')).toBeInTheDocument();
    await userEvent.click(fewer);
    expect(screen.getByTestId('people-count')).toHaveTextContent('2');
    expect(onCalculateCost.mock.calls.map((c) => c[1])).toEqual([1, 2, 3, 2]);
  });

  it('stops at ten people when there are more seats', async () => {
    renderForm('short', {
      publicClass: { ...seatsClass, capacity: 20, spotsRemaining: 20 },
    });
    const more = screen.getByRole('button', { name: 'One more person' });
    for (let i = 0; i < 9; i++) await userEvent.click(more);
    expect(more).toBeDisabled();
    expect(
      screen.getByText('You can sign up 10 people at a time.')
    ).toBeInTheDocument();
  });

  it("shows the server's numbers, not its own sums", async () => {
    renderForm('short', {
      onCalculateCost: vi.fn(async () => ({
        ...price(1),
        quantity: 7,
        pricePerItemCents: 1234,
        originalCostCents: 9999,
        totalCents: 4321,
      })),
    });
    const lines = await screen.findByTestId('short-cost-lines');
    expect(lines).toHaveTextContent('7 people, $12.34 each');
    expect(lines).toHaveTextContent('$99.99');
    expect(lines).toHaveTextContent('$43.21');
  });

  it('prices a typed code when the box is left, without pressing Apply', async () => {
    const { onSubmit } = renderForm('short');
    set('Name', 'Olive Thompson');
    set('Email', 'olive@example.com');
    await click(/Add a discount code/);
    await userEvent.type(screen.getByLabelText('Discount code'), 'save10');
    await userEvent.tab();
    expect(await screen.findByText('10% off applied.')).toBeInTheDocument();
    await userEvent.click(await payButton('Pay $47.70'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  });

  it('says when a code did nothing', async () => {
    renderForm('short');
    await click(/Add a discount code/);
    set('Discount code', 'NOPE');
    await click('Apply');
    expect(
      await screen.findByText(/That code didn't change the price/)
    ).toBeInTheDocument();
  });
});

describe('short form: pressing Pay with something missing', () => {
  it('goes to the first missing answer, then the next', async () => {
    const { onSubmit } = renderForm('short');
    const pay = await payButton();
    await userEvent.click(pay);
    expect(screen.getByLabelText('Name')).toHaveFocus();
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription(
      /name is required/i
    );

    set('Name', 'Olive Thompson');
    await userEvent.click(pay);
    expect(screen.getByLabelText('Email')).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('opens the section a hidden problem is in', async () => {
    const { onSubmit } = renderForm('short');
    set('Name', 'Olive Thompson');
    set('Email', 'olive@example.com');
    const more = screen.getByRole('button', { name: /Add a discount code/ });
    await userEvent.click(more);
    set(/Phone/, '12');
    await userEvent.click(more);
    expect(screen.queryByLabelText(/Phone/)).toBeNull();

    await userEvent.click(await payButton());
    expect(screen.getByLabelText(/Phone/)).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("opens the extra people for a mistake in someone's email", async () => {
    const { onSubmit } = renderForm('short');
    set('Name', 'Olive Thompson');
    set('Email', 'olive@example.com');
    await click('One more person');
    const link = screen.getByRole('button', { name: /Add their names/ });
    await userEvent.click(link);
    set('Person 2 email', 'nope');
    await userEvent.click(link);

    await userEvent.click(await payButton());
    expect(screen.getByLabelText('Person 2 email')).toHaveFocus();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('goes to the hours first for a private-hours class', async () => {
    renderForm('short', { publicClass: hoursClass });
    await userEvent.click(await payButton());
    expect(screen.getByText('Choose an hour for your group')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /10:00–11:00 AM/ })).toHaveFocus();
  });

  it('keeps Google Pay closed and goes to the problem', async () => {
    renderForm('short');
    await payButton();
    let allowed: boolean | undefined;
    act(() => {
      allowed = beforeGooglePay?.();
    });
    expect(allowed).toBe(false);
    expect(screen.getByLabelText('Name')).toHaveFocus();
  });

  it('says the waiver is what is holding up paying', async () => {
    renderForm('short', { requiredAgreements: [waiver] });
    expect(await payButton()).toBeDisabled();
    expect(screen.getByText('Sign the waiver above to pay.')).toBeInTheDocument();
    await click('Sign');
    expect(await payButton()).toBeEnabled();
    expect(screen.queryByText('Sign the waiver above to pay.')).toBeNull();
  });
});

describe('short form: never pays a price that is not on the button', () => {
  /** Answers price requests by hand, in any order. */
  function manualPrices() {
    const pending: { quantity: number; ok: () => void; fail: () => void }[] = [];
    const onCalculateCost = vi.fn(
      (_id: string, quantity: number, code?: string) =>
        new Promise<CalculateRegistrationCostResponse>((resolve, reject) => {
          pending.push({
            quantity,
            ok: () => resolve(price(quantity, code)),
            fail: () => reject(new Error('offline')),
          });
        })
    );
    return { pending, onCalculateCost };
  }

  it('ignores an old answer that lands after a newer one', async () => {
    const { pending, onCalculateCost } = manualPrices();
    renderForm('short', { onCalculateCost });
    await act(async () => pending[0].ok());
    await click('One more person');
    await click('One more person');

    await act(async () => pending[2].ok());
    await act(async () => pending[1].ok());
    expect(await payButton('Pay $159.00')).toBeEnabled();
    expect(screen.getByTestId('short-cost-lines')).toHaveTextContent('3 people');
  });

  it('cannot be paid while the price is being worked out', async () => {
    const { pending, onCalculateCost } = manualPrices();
    const { onSubmit } = renderForm('short', { onCalculateCost });
    await act(async () => pending[0].ok());
    set('Name', 'Olive Thompson');
    set('Email', 'olive@example.com');
    await click('One more person');

    const updating = await payButton('Updating price…');
    expect(updating).toBeDisabled();
    act(() => expect(beforeGooglePay?.()).toBe(false));
    await act(async () => pending[1].ok());
    await userEvent.click(await payButton('Pay $106.00'));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0].quantity).toBe(2);
  });

  it('asks again when the price could not be loaded', async () => {
    const { pending, onCalculateCost } = manualPrices();
    const { onSubmit } = renderForm('short', { onCalculateCost });
    await act(async () => pending[0].ok());
    set('Name', 'Olive Thompson');
    set('Email', 'olive@example.com');
    await click('One more person');
    await act(async () => pending[1].fail());

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent("We couldn't load the price");
    // The old total is gone, and Pay asks for a new one instead of paying.
    expect(screen.queryByTestId('short-cost-lines')).toBeNull();
    await userEvent.click(await payButton('Update price'));
    expect(onSubmit).not.toHaveBeenCalled();
    await act(async () => pending[2].fail());
    await userEvent.click(
      within(screen.getByRole('alert')).getByRole('button', { name: 'Try again' })
    );
    await act(async () => pending[3].ok());
    expect(await payButton('Pay $106.00')).toBeEnabled();
  });

  it('keeps the count still while the payment is being sent', async () => {
    renderForm('short', {
      onSubmit: vi.fn(() => new Promise<CreateRegistrationResponse>(() => undefined)),
    });
    set('Name', 'Olive Thompson');
    set('Email', 'olive@example.com');
    await userEvent.click(await payButton());
    expect(await payButton('Processing…')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'One more person' })).toBeDisabled();
  });
});

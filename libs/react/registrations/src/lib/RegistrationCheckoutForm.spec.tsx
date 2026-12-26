// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import type { PublicClass } from '@maple/ts/domain';
import type {
  CalculateRegistrationCostResponse,
  CreateRegistrationResponse,
  PreviewGiftCardForClassRequest,
  PreviewGiftCardForClassResponse,
} from '@maple/ts/firebase/api-types';

// Mock @maple/react/agreements — SigningForm depends on signature_pad
// which isn't available in jsdom. This mock renders a "Sign" button that
// calls onSubmit with minimal valid data so we can simulate signing.
vi.mock('@maple/react/agreements', () => ({
  SigningForm: ({
    onSubmit,
    templateName,
  }: {
    onSubmit: (data: Record<string, unknown>) => Promise<void>;
    templateName: string;
  }) => (
    <div data-testid="mock-signing-form">
      <span>{templateName}</span>
      <button
        data-testid={`sign-agreement-${templateName}`}
        onClick={() =>
          onSubmit({
            signatureData: 'data:image/png;base64,mock',
            printedName: 'Jane Doe',
            isMinor: false,
          })
        }
      >
        Sign {templateName}
      </button>
    </div>
  ),
}));

// Capture the onDigitalWalletToken callback so tests can simulate
// Google Pay / Apple Pay token events from outside the component.
let capturedDigitalWalletTokenCallback: ((token: string) => void) | undefined;
let capturedInitErrorCallback: (() => void) | undefined;
let capturedBeforeDigitalWallet: (() => boolean) | undefined;
let capturedHasOtherWallet: boolean | undefined;
let capturedCardHidden: boolean | undefined;
let capturedTotalCents: number | undefined;
let capturedEnableGiftCard: boolean | undefined;

// Gift card field handle the mock hands the form (#301). Tests swap the
// tokenize result to simulate typing different cards.
const giftCardApi = {
  attach: vi.fn(async (_el: HTMLElement) => undefined),
  tokenize: vi.fn(async () => 'gift-nonce'),
  destroy: vi.fn(async () => undefined),
};

// Allow individual tests to override how the mocked tokenize function
// behaves (e.g. to keep the promise pending and simulate Square's SDK
// taking a moment to produce a nonce). Default is an instant resolve.
let mockTokenizeImpl: () => Promise<{
  nonce: string;
  verificationToken?: string;
}> = () => Promise.resolve({ nonce: 'test-nonce' });

// Mock SquareCardForm — the real one loads Square's Web Payments SDK
// from a CDN, which isn't available in jsdom. We emulate the minimum
// surface the parent depends on: signalling ready, exposing a tokenize
// function, and rendering afterCardContent (which contains the button).
vi.mock('./SquareCardForm', () => ({
  WALLET_BUTTON_HEIGHT: 48,
  WALLET_BUTTON_RADIUS: 8,
  SquareCardForm: ({
    onReady,
    onInitError,
    onTokenizeRef,
    onDigitalWalletToken,
    beforeDigitalWallet,
    hasOtherWallet,
    afterCardContent,
    enableGiftCard,
    onGiftCardRef,
    cardHidden,
    totalCents,
  }: {
    onReady?: () => void;
    onInitError?: () => void;
    onTokenizeRef: (
      fn: () => Promise<{ nonce: string; verificationToken?: string }>
    ) => void;
    onDigitalWalletToken?: (token: string) => void;
    beforeDigitalWallet?: () => boolean;
    hasOtherWallet?: boolean;
    afterCardContent?: React.ReactNode;
    enableGiftCard?: boolean;
    onGiftCardRef?: (api: typeof giftCardApi) => void;
    cardHidden?: boolean;
    totalCents?: number;
  }) => {
    capturedBeforeDigitalWallet = beforeDigitalWallet;
    capturedHasOtherWallet = hasOtherWallet;
    capturedCardHidden = cardHidden;
    capturedTotalCents = totalCents;
    capturedEnableGiftCard = enableGiftCard;
    useEffect(() => {
      onTokenizeRef(() => mockTokenizeImpl());
      if (enableGiftCard) onGiftCardRef?.(giftCardApi);
      onReady?.();
      // oxlint-disable-next-line react/exhaustive-deps
    }, [onReady, onTokenizeRef]);
    useEffect(() => {
      capturedDigitalWalletTokenCallback = onDigitalWalletToken;
      capturedInitErrorCallback = onInitError;
    }, [onDigitalWalletToken, onInitError]);
    return <div data-testid="mock-square-form">{afterCardContent}</div>;
  },
}));

import {
  RegistrationCheckoutForm,
  RequiredAgreementTemplate,
} from './RegistrationCheckoutForm';

const mockPublicClass = {
  id: 'class-1',
  name: 'Test Class',
  description: 'Test description',
  sessions: [{ dateTime: '2099-06-15T14:00:00.000Z' }],
  durationMinutes: 60,
  capacity: 10,
  spotsRemaining: 5,
  priceCents: 5000,
  skillLevel: 'All Levels',
} as unknown as PublicClass;

// Each test that exercises the add/remove attendee path patches
// onCalculateCost to return a per-call response that echoes back the
// quantity it was called with — the new server-truth contract — so
// the CostSummary line item ("N x $price") reflects what the server
// actually priced rather than a locally-derived count.
function makeCostResponse(
  quantity: number,
  pricePerItemCents = 5000
): CalculateRegistrationCostResponse {
  return {
    quantity,
    pricePerItemCents,
    originalCostCents: pricePerItemCents * quantity,
    discountAmountCents: 0,
    finalCostCents: pricePerItemCents * quantity,
    taxRatePercent: 0,
    taxAmountCents: 0,
    totalCents: pricePerItemCents * quantity,
  };
}

const mockCostResponse: CalculateRegistrationCostResponse = makeCostResponse(1);

const mockRegistrationResponse = {
  registration: { pricePaidCents: 5000 },
  confirmationNumber: 'CONF123',
} as unknown as CreateRegistrationResponse;

describe('RegistrationCheckoutForm submit flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTokenizeImpl = () => Promise.resolve('test-nonce');
  });

  // @testing-library/react v13+ auto-registers cleanup only when Vitest
  // globals are enabled. This spec runs under both the project config
  // (globals: true) and the repo-root config during CI coverage runs
  // (globals: false). Explicit cleanup keeps tests isolated under either.
  afterEach(() => {
    cleanup();
  });

  it('blocks submit and surfaces validation errors when the form is empty', async () => {
    const user = userEvent.setup();

    const onSubmit = vi.fn();
    const onCalculateCost = vi.fn().mockResolvedValue(mockCostResponse);
    const onSuccess = vi.fn();

    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        onCalculateCost={onCalculateCost}
        onSubmit={onSubmit}
        onSuccess={onSuccess}
      />
    );

    const registerButton = await screen.findByRole('button', {
      name: /Register & Pay/,
    });
    await waitFor(() => expect(registerButton).toBeEnabled());

    // Submit without filling anything — the Vest suite should reject.
    await user.click(registerButton);

    await waitFor(() => {
      expect(screen.getByText(/name is required/i)).toBeInTheDocument();
      expect(screen.getByText(/email is required/i)).toBeInTheDocument();
    });

    // Backend must not be called.
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('offers to fix a mistyped email domain and applies it on click', async () => {
    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        onCalculateCost={vi.fn().mockResolvedValue(mockCostResponse)}
        onSubmit={vi.fn()}
        onSuccess={vi.fn()}
      />
    );
    // Built at runtime so no real-looking address sits in the source.
    const typed = ['jane', 'gnail.com'].join('@');
    const fixed = ['jane', 'gmail.com'].join('@');
    const field = await screen.findByLabelText(/Email Address/);

    expect(screen.queryByTestId('email-typo-hint')).toBeNull();
    fireEvent.change(field, { target: { value: typed } });
    expect(screen.getByTestId('email-typo-hint')).toHaveTextContent(
      `Did you mean ${fixed}?`
    );

    fireEvent.click(screen.getByRole('button', { name: fixed }));
    await waitFor(() => expect(field).toHaveValue(fixed));
    expect(screen.queryByTestId('email-typo-hint')).toBeNull();
  });

  it('blocks submit on an invalid email and lets it through once corrected', async () => {
    const user = userEvent.setup();

    const onSubmit = vi.fn().mockResolvedValue(mockRegistrationResponse);
    const onCalculateCost = vi.fn().mockResolvedValue(mockCostResponse);
    const onSuccess = vi.fn();

    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        onCalculateCost={onCalculateCost}
        onSubmit={onSubmit}
        onSuccess={onSuccess}
      />
    );

    const registerButton = await screen.findByRole('button', {
      name: /Register & Pay/,
    });
    await waitFor(() => expect(registerButton).toBeEnabled());

    fireEvent.change(screen.getByLabelText(/Full Name/), {
      target: { value: 'Jane Doe' },
    });
    fireEvent.change(screen.getByLabelText(/Email Address/), {
      target: { value: 'not-an-email' },
    });

    await user.click(registerButton);

    await waitFor(() => {
      expect(
        screen.getByText(/email must be a valid email address/i)
      ).toBeInTheDocument();
    });
    expect(onSubmit).not.toHaveBeenCalled();

    // Fix the email and resubmit — it should now pass.
    fireEvent.change(screen.getByLabelText(/Email Address/), {
      target: { value: 'jane@example.com' },
    });

    await user.click(registerButton);

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });

  it('flips the Register button to its loading state while Square tokenization is still pending', async () => {
    const user = userEvent.setup();

    // Square's tokenize call is the first await in the click handler. Hold
    // its promise pending so we can observe the button state *before* the
    // backend onSubmit is ever reached.
    let resolveTokenize!: (result: { nonce: string }) => void;
    mockTokenizeImpl = () =>
      new Promise<{ nonce: string }>((resolve) => {
        resolveTokenize = resolve;
      });

    const onSubmit = vi.fn().mockResolvedValue(mockRegistrationResponse);
    const onCalculateCost = vi.fn().mockResolvedValue(mockCostResponse);
    const onSuccess = vi.fn();

    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        onCalculateCost={onCalculateCost}
        onSubmit={onSubmit}
        onSuccess={onSuccess}
      />
    );

    const registerButton = await screen.findByRole('button', {
      name: /Register & Pay/,
    });
    await waitFor(() => expect(registerButton).toBeEnabled());

    fireEvent.change(screen.getByLabelText(/Full Name/), {
      target: { value: 'Jane Doe' },
    });
    fireEvent.change(screen.getByLabelText(/Email Address/), {
      target: { value: 'jane@example.com' },
    });

    await user.click(registerButton);

    // While tokenize is still pending, the button must already show its
    // loading state — that's the regression this test guards against.
    const processingButton = await screen.findByRole('button', {
      name: /Processing/,
    });
    expect(processingButton).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();

    // Resolve tokenize → onSubmit runs → onSuccess fires.
    await act(async () => {
      resolveTokenize({ nonce: 'square-nonce' });
    });

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ paymentNonce: 'square-nonce' })
    );
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });

  it('restores the Register button to its default state when the backend call fails', async () => {
    const user = userEvent.setup();

    const onSubmit = vi
      .fn()
      .mockRejectedValue(new Error('Payment declined by issuer'));
    const onCalculateCost = vi.fn().mockResolvedValue(mockCostResponse);
    const onSuccess = vi.fn();

    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        onCalculateCost={onCalculateCost}
        onSubmit={onSubmit}
        onSuccess={onSuccess}
      />
    );

    const registerButton = await screen.findByRole('button', {
      name: /Register & Pay/,
    });
    await waitFor(() => expect(registerButton).toBeEnabled());

    fireEvent.change(screen.getByLabelText(/Full Name/), {
      target: { value: 'Jane Doe' },
    });
    fireEvent.change(screen.getByLabelText(/Email Address/), {
      target: { value: 'jane@example.com' },
    });

    await user.click(registerButton);

    // After the rejection, the button must flip back from "Processing..."
    // to its default label so the user can correct + retry.
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Register & Pay/ })
      ).toBeEnabled();
    });
    expect(screen.getByText(/Payment declined by issuer/)).toBeInTheDocument();
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it('disables the Register button immediately on click and ignores repeat clicks while the backend is cold-starting', async () => {
    const user = userEvent.setup();

    // Simulate a cold-starting cloud function: the promise stays pending
    // until we manually resolve it. Without the fix, an impatient user's
    // second click in this window triggers a second charge.
    let resolveSubmit!: (value: CreateRegistrationResponse) => void;
    const slowSubmit = vi.fn(
      () =>
        new Promise<CreateRegistrationResponse>((resolve) => {
          resolveSubmit = resolve;
        })
    );
    const onCalculateCost = vi.fn().mockResolvedValue(mockCostResponse);
    const onSuccess = vi.fn();

    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        onCalculateCost={onCalculateCost}
        onSubmit={slowSubmit}
        onSuccess={onSuccess}
      />
    );

    const registerButton = await screen.findByRole('button', {
      name: /Register & Pay/,
    });
    await waitFor(() => expect(registerButton).toBeEnabled());

    fireEvent.change(screen.getByLabelText(/Full Name/), {
      target: { value: 'Jane Doe' },
    });
    fireEvent.change(screen.getByLabelText(/Email Address/), {
      target: { value: 'jane@example.com' },
    });

    await user.click(registerButton);

    // Immediately after click the button flips to the loading state,
    // before the cold-start onSubmit has resolved.
    const processingButton = screen.getByRole('button', { name: /Processing/ });
    expect(processingButton).toBeDisabled();
    expect(slowSubmit).toHaveBeenCalledTimes(1);

    // Impatient user keeps clicking while the cold start is pending —
    // both through userEvent (respects disabled) and fireEvent (doesn't).
    await user.click(processingButton);
    fireEvent.click(processingButton);
    fireEvent.click(processingButton);
    fireEvent.click(processingButton);

    // Backend was only called once despite repeat clicks.
    expect(slowSubmit).toHaveBeenCalledTimes(1);
    expect(processingButton).toBeDisabled();

    // Cold start finally responds.
    await act(async () => {
      resolveSubmit(mockRegistrationResponse);
    });

    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    expect(onSuccess).toHaveBeenCalledWith({
      confirmationNumber: 'CONF123',
      customerName: 'Jane Doe',
      customerEmail: 'jane@example.com',
      pricePaidCents: 5000,
      quantity: 1,
    });
    expect(slowSubmit).toHaveBeenCalledTimes(1);
  });
});

// ============================================================
// Digital wallet + agreement signing
// ============================================================

const mockAgreement: RequiredAgreementTemplate = {
  templateId: 'tmpl-1',
  templateName: 'Class Waiver',
  sections: [
    {
      type: 'text',
      title: 'Liability Waiver',
      content: 'You agree to the terms.',
    },
  ] as RequiredAgreementTemplate['sections'],
  supportsMinor: false,
};

describe('RegistrationCheckoutForm — digital wallet + agreements', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedDigitalWalletTokenCallback = undefined;
  });

  afterEach(() => {
    cleanup();
  });

  function renderWithAgreements(overrides: {
    onSubmit?: ReturnType<typeof vi.fn>;
    onSuccess?: ReturnType<typeof vi.fn>;
  } = {}) {
    const onSubmit =
      overrides.onSubmit ??
      vi.fn().mockResolvedValue(mockRegistrationResponse);
    const onCalculateCost = vi.fn().mockResolvedValue(mockCostResponse);
    const onSuccess = overrides.onSuccess ?? vi.fn();

    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        applePayCheckoutUrl="https://business.example.com/apple-pay-checkout"
        requiredAgreements={[mockAgreement]}
        onCalculateCost={onCalculateCost}
        onSubmit={onSubmit}
        onSuccess={onSuccess}
      />
    );

    return { onSubmit, onSuccess };
  }

  async function fillCustomerInfo() {
    fireEvent.change(screen.getByLabelText(/Full Name/), {
      target: { value: 'Jane Doe' },
    });
    fireEvent.change(screen.getByLabelText(/Email Address/), {
      target: { value: 'jane@example.com' },
    });
  }

  it('blocks digital wallet token when agreements are unsigned', async () => {
    const { onSubmit } = renderWithAgreements();

    // Wait for Square form to initialise and capture callback
    await waitFor(() => expect(capturedDigitalWalletTokenCallback).toBeDefined());

    await fillCustomerInfo();

    // The Google Pay sheet must not open while the agreement is unsigned
    expect(capturedBeforeDigitalWallet?.()).toBe(false);

    // Simulate Google Pay returning a token while agreement is unsigned
    await act(async () => {
      capturedDigitalWalletTokenCallback!('google-pay-nonce');
    });

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('allows digital wallet token after agreements are signed', async () => {
    const { onSubmit, onSuccess } = renderWithAgreements();

    await waitFor(() => expect(capturedDigitalWalletTokenCallback).toBeDefined());

    await fillCustomerInfo();

    // Sign the agreement via the mock SigningForm button
    const signButton = screen.getByTestId('sign-agreement-Class Waiver');
    await act(async () => {
      fireEvent.click(signButton);
    });

    // Agreement should now show as signed
    await waitFor(() => {
      expect(screen.getByText(/Class Waiver — Signed/)).toBeInTheDocument();
    });

    // Now the Google Pay sheet may open and the token should go through
    expect(capturedBeforeDigitalWallet?.()).toBe(true);
    await act(async () => {
      capturedDigitalWalletTokenCallback!('google-pay-nonce');
    });

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        paymentNonce: 'google-pay-nonce',
        agreements: expect.arrayContaining([
          expect.objectContaining({ templateId: 'tmpl-1' }),
        ]),
      })
    );
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });

  it('disables the Register & Pay button when agreements are unsigned', async () => {
    renderWithAgreements();

    const registerButton = await screen.findByRole('button', {
      name: /Register & Pay/,
    });

    // Button should be disabled because agreement isn't signed
    await waitFor(() => expect(registerButton).toBeDisabled());

    // Sign the agreement
    const signButton = screen.getByTestId('sign-agreement-Class Waiver');
    await act(async () => {
      fireEvent.click(signButton);
    });

    await waitFor(() => expect(registerButton).toBeEnabled());
  });
});

// ============================================================
// Quantity recalculation when attendees are added / removed
//
// Regression: legacy PR #417 introduced a multi-attendee flow that called
// `calculateCost(quantity.value + 1)` after pushing a new attendee
// into the signal. Because `quantity` is a computed of
// `additionalAttendees.length + 1`, reading it after the write
// already reflects the new total — the +1 double-counted and the
// backend returned cost for N+1 people while the UI displayed N.
// Customers were overcharged by one ticket. These tests lock in
// the corrected behaviour.
// ============================================================
describe('RegistrationCheckoutForm — attendee quantity recalculation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('recalculates cost with the new total (not total+1) when an attendee is added', async () => {
    const user = userEvent.setup();

    const onCalculateCost = vi
      .fn()
      .mockImplementation(async (_classId: string, qty: number) =>
        makeCostResponse(qty)
      );

    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        onCalculateCost={onCalculateCost}
        onSubmit={vi.fn()}
        onSuccess={vi.fn()}
      />
    );

    // Initial mount fires onCalculateCost with quantity 1.
    await waitFor(() =>
      expect(onCalculateCost).toHaveBeenCalledWith('class-1', 1, undefined)
    );

    await user.click(
      screen.getByRole('button', { name: /Add another person/ })
    );

    // Adding one attendee → 2 people total, not 3.
    await waitFor(() =>
      expect(onCalculateCost).toHaveBeenLastCalledWith('class-1', 2, undefined)
    );
    // And the user-visible cost summary line item reflects that.
    expect(screen.getByText(/2 x \$50\.00/)).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /Add another person/ })
    );

    // Adding a second attendee → 3 people total, not 4.
    await waitFor(() =>
      expect(onCalculateCost).toHaveBeenLastCalledWith('class-1', 3, undefined)
    );
    await waitFor(() =>
      expect(screen.getByText(/3 x \$50\.00/)).toBeInTheDocument()
    );
  });

  it('recalculates cost with the new total (not total-1) when an attendee is removed', async () => {
    const user = userEvent.setup();

    const onCalculateCost = vi
      .fn()
      .mockImplementation(async (_classId: string, qty: number) =>
        makeCostResponse(qty)
      );

    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        onCalculateCost={onCalculateCost}
        onSubmit={vi.fn()}
        onSuccess={vi.fn()}
      />
    );

    await waitFor(() =>
      expect(onCalculateCost).toHaveBeenCalledWith('class-1', 1, undefined)
    );

    // Add two attendees so we can remove one.
    await user.click(
      screen.getByRole('button', { name: /Add another person/ })
    );
    await user.click(
      screen.getByRole('button', { name: /Add another person/ })
    );
    await waitFor(() =>
      expect(onCalculateCost).toHaveBeenLastCalledWith('class-1', 3, undefined)
    );

    // Remove the first attendee → 2 people total, not 1.
    await user.click(
      screen.getByRole('button', { name: /Remove additional person 1/ })
    );
    await waitFor(() =>
      expect(onCalculateCost).toHaveBeenLastCalledWith('class-1', 2, undefined)
    );
    await waitFor(() =>
      expect(screen.getByText(/2 x \$50\.00/)).toBeInTheDocument()
    );
  });

  it('renders the cost summary line item from the server response, not from local state', async () => {
    // Source-of-truth contract: even if the server priced a different
    // quantity than the UI thinks it asked for, the cost summary
    // displays what the server said. This is the structural guarantee
    // that prevents the line-item / totals divergence from legacy #423.
    const onCalculateCost = vi.fn().mockResolvedValue({
      quantity: 7,
      pricePerItemCents: 1234,
      originalCostCents: 8638,
      discountAmountCents: 0,
      finalCostCents: 8638,
      taxRatePercent: 0,
      taxAmountCents: 0,
      totalCents: 8638,
    } satisfies CalculateRegistrationCostResponse);

    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        onCalculateCost={onCalculateCost}
        onSubmit={vi.fn()}
        onSuccess={vi.fn()}
      />
    );

    // Backend was asked for qty=1, but it (hypothetically) returned
    // qty=7 / $12.34 ea. The UI must render the server's numbers —
    // the line-item multiplier and per-item price come straight from
    // the response object.
    await waitFor(() => {
      expect(screen.getByText(/7 x \$12\.34/)).toBeInTheDocument();
    });
    // $86.38 appears in originalCost line, Total line, AND the Pay
    // button label — use getAllByText since we only need to confirm
    // the value is present, not that it's unique.
    expect(screen.getAllByText(/\$86\.38/).length).toBeGreaterThanOrEqual(2);
  });
});

describe('RegistrationCheckoutForm — hosted-checkout fallback', () => {
  it('offers "Continue to secure checkout" when the card form fails to init, then calls onHostedCheckout and redirects', async () => {
    const onHostedCheckout = vi
      .fn()
      .mockResolvedValue({ checkoutUrl: 'https://square.link/u/abc' });

    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        applePayCheckoutUrl="https://business.example.com/apple-pay-checkout"
        onCalculateCost={vi.fn().mockResolvedValue(makeCostResponse(1))}
        onSubmit={vi.fn()}
        onHostedCheckout={onHostedCheckout}
        onSuccess={vi.fn()}
      />
    );

    await waitFor(() => expect(capturedInitErrorCallback).toBeDefined());

    fireEvent.change(screen.getByLabelText(/Full Name/), {
      target: { value: 'Jane Doe' },
    });
    fireEvent.change(screen.getByLabelText(/Email Address/), {
      target: { value: 'jane@example.com' },
    });

    // Before failure: the normal pay button is shown, not the fallback.
    expect(screen.getByText(/Register & Pay/)).toBeInTheDocument();
    expect(screen.queryByText(/Continue to secure checkout/)).toBeNull();

    // Card form fails to initialize (e.g. Safari ITP).
    await act(async () => {
      capturedInitErrorCallback!();
    });

    const fallbackBtn = await screen.findByText(/Continue to secure checkout/);

    await act(async () => {
      fireEvent.click(fallbackBtn);
    });

    await waitFor(() => expect(onHostedCheckout).toHaveBeenCalledTimes(1));
    const arg = onHostedCheckout.mock.calls[0][0];
    expect(arg).toEqual(
      expect.objectContaining({
        classId: 'class-1',
        customerEmail: 'jane@example.com',
        customerName: 'Jane Doe',
        quantity: 1,
      })
    );
    // No card nonce on the hosted path.
    expect(arg).not.toHaveProperty('paymentNonce');
  });

  it('does not offer the fallback when onHostedCheckout is not provided', async () => {
    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        applePayCheckoutUrl="https://business.example.com/apple-pay-checkout"
        onCalculateCost={vi.fn().mockResolvedValue(makeCostResponse(1))}
        onSubmit={vi.fn()}
        onSuccess={vi.fn()}
      />
    );

    await waitFor(() => expect(capturedInitErrorCallback).toBeDefined());
    await act(async () => {
      capturedInitErrorCallback!();
    });

    // Still just the (disabled) pay button — no fallback offered.
    expect(screen.getByText(/Register & Pay/)).toBeInTheDocument();
    expect(screen.queryByText(/Continue to secure checkout/)).toBeNull();
  });
});

/**
 * Apple Pay only works in Safari with Wallet set up. The button used to show
 * in every browser and open a popup that only said "Apple Pay is only
 * available on Safari".
 */
describe('RegistrationCheckoutForm — Apple Pay availability', () => {
  afterEach(() => {
    cleanup();
    delete (window as { ApplePaySession?: unknown }).ApplePaySession;
  });

  function renderWithWallets(): void {
    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        applePayCheckoutUrl="https://business.example.com/apple-pay-checkout"
        showDigitalWallets
        onCalculateCost={vi.fn().mockResolvedValue(mockCostResponse)}
        onSubmit={vi.fn()}
        onSuccess={vi.fn()}
      />
    );
  }

  it('hides the Apple Pay button where the browser cannot make Apple Pay payments', async () => {
    renderWithWallets();

    await waitFor(() => expect(capturedHasOtherWallet).toBe(false));
    expect(screen.queryByText(/Pay with Apple Pay/)).not.toBeInTheDocument();
  });

  it('shows it, full height, in Safari with Wallet set up', async () => {
    (window as { ApplePaySession?: unknown }).ApplePaySession = {
      canMakePayments: () => true,
    };
    renderWithWallets();

    const button = await screen.findByText(/Pay with Apple Pay/);
    expect(button).toHaveStyle({ height: '48px' });
    // The card form shows the "or pay with card" divider for it.
    expect(capturedHasOtherWallet).toBe(true);
  });

  it('hides it when the device has no Wallet card', async () => {
    (window as { ApplePaySession?: unknown }).ApplePaySession = {
      canMakePayments: () => false,
    };
    renderWithWallets();

    await waitFor(() => expect(capturedHasOtherWallet).toBe(false));
    expect(screen.queryByText(/Pay with Apple Pay/)).not.toBeInTheDocument();
  });
});

describe('RegistrationCheckoutForm — private group hours', () => {
  // Sat Dec 5 2099 at 10:00, 11:30 and 1:00 ET; the 11:30 hour is taken.
  const hoursClass = {
    ...mockPublicClass,
    id: 'class-hours',
    name: 'Holiday Ornament Party',
    format: 'privateHours',
    capacity: 12,
    priceCents: 6000,
    spotsRemaining: 2,
    sessions: [
      { dateTime: '2099-12-05T15:00:00.000Z' },
      { dateTime: '2099-12-05T16:30:00.000Z' },
      { dateTime: '2099-12-05T18:00:00.000Z' },
    ],
    bookedSlotStarts: ['2099-12-05T16:30:00.000Z'],
  } as unknown as PublicClass;

  beforeEach(() => {
    vi.clearAllMocks();
    mockTokenizeImpl = () => Promise.resolve({ nonce: 'test-nonce' });
  });
  afterEach(() => cleanup());

  function renderForm(onSubmit = vi.fn().mockResolvedValue(mockRegistrationResponse)) {
    const onSuccess = vi.fn();
    render(
      <RegistrationCheckoutForm
        publicClass={hoursClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        onCalculateCost={vi.fn().mockResolvedValue(makeCostResponse(1, 6000))}
        onSubmit={onSubmit}
        onSuccess={onSuccess}
      />
    );
    return { onSubmit, onSuccess };
  }

  it('asks for a day and an hour, and a group size instead of extra people', async () => {
    renderForm();

    expect(screen.getByRole('heading', { name: 'Pick a day' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sat, Dec 5/ })).toHaveTextContent('2 open');
    expect(screen.getByRole('button', { name: /10:00–11:00 AM/ })).toBeEnabled();
    expect(screen.getByRole('button', { name: /11:30 AM–12:30 PM/ })).toBeDisabled();
    expect(screen.getByRole('heading', { name: 'How many in your group?' })).toBeInTheDocument();
    expect(screen.queryByText(/Anyone else coming/)).toBeNull();
  });

  it('will not submit without an hour and a group size', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();
    fireEvent.change(screen.getByLabelText(/Full Name/), { target: { value: 'Robin Ashfield' } });
    fireEvent.change(screen.getByLabelText(/Email Address/), {
      target: { value: 'robin@example.com' },
    });

    const pay = await screen.findByRole('button', { name: /Register & Pay/ });
    await waitFor(() => expect(pay).toBeEnabled());
    await user.click(pay);

    await waitFor(() => {
      expect(screen.getByText('Choose an hour for your group')).toBeInTheDocument();
      expect(screen.getByText(/roughly how many are coming/)).toBeInTheDocument();
    });
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('books the chosen hour once for the whole group', async () => {
    const user = userEvent.setup();
    const { onSubmit, onSuccess } = renderForm();

    await user.click(screen.getByRole('button', { name: /1:00–2:00 PM/ }));
    fireEvent.change(screen.getByLabelText(/People, up to 12/), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText(/Full Name/), { target: { value: 'Robin Ashfield' } });
    fireEvent.change(screen.getByLabelText(/Email Address/), {
      target: { value: 'robin@example.com' },
    });

    const pay = await screen.findByRole('button', { name: /Register & Pay/ });
    await waitFor(() => expect(pay).toBeEnabled());
    await user.click(pay);

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      classId: 'class-hours',
      quantity: 1,
      slotStart: '2099-12-05T18:00:00.000Z',
      groupSize: 8,
    });
    expect(onSubmit.mock.calls[0][0].additionalAttendees).toBeUndefined();
    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(
        expect.objectContaining({ slotStart: '2099-12-05T18:00:00.000Z' })
      )
    );
  });

  it('refuses a group bigger than the largest group', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm();
    await user.click(screen.getByRole('button', { name: /10:00–11:00 AM/ }));
    fireEvent.change(screen.getByLabelText(/People, up to 12/), { target: { value: '20' } });
    fireEvent.change(screen.getByLabelText(/Full Name/), { target: { value: 'Robin Ashfield' } });
    fireEvent.change(screen.getByLabelText(/Email Address/), {
      target: { value: 'robin@example.com' },
    });
    const pay = await screen.findByRole('button', { name: /Register & Pay/ });
    await waitFor(() => expect(pay).toBeEnabled());
    await user.click(pay);

    await waitFor(() =>
      expect(screen.getByText('Groups are up to 12 people')).toBeInTheDocument()
    );
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe('RegistrationCheckoutForm — waitlist for a booked hour', () => {
  const hoursClass = {
    ...mockPublicClass,
    id: 'class-hours',
    format: 'privateHours',
    capacity: 12,
    priceCents: 6000,
    spotsRemaining: 1,
    sessions: [
      { dateTime: '2099-12-05T15:00:00.000Z' },
      { dateTime: '2099-12-05T16:30:00.000Z' },
    ],
    bookedSlotStarts: ['2099-12-05T16:30:00.000Z'],
  } as unknown as PublicClass;

  afterEach(() => cleanup());

  function renderForm(onJoinHourWaitlist?: (s: string, e: string) => Promise<{ added: boolean }>) {
    render(
      <RegistrationCheckoutForm
        publicClass={hoursClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        onCalculateCost={vi.fn().mockResolvedValue(makeCostResponse(1, 6000))}
        onSubmit={vi.fn()}
        onSuccess={vi.fn()}
        onJoinHourWaitlist={onJoinHourWaitlist}
      />
    );
  }

  it('keeps a booked hour unpickable when no waitlist handler is given', () => {
    renderForm();
    expect(screen.getByRole('button', { name: /11:30 AM–12:30 PM/ })).toBeDisabled();
  });

  it('joins the waitlist for the booked hour', async () => {
    const user = userEvent.setup();
    const join = vi.fn().mockResolvedValue({ added: true });
    renderForm(join);

    const booked = screen.getByRole('button', { name: /11:30 AM–12:30 PM/ });
    expect(booked).toHaveTextContent('Booked · join waitlist');
    await user.click(booked);
    expect(booked).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Sat, Dec 5, 11:30 AM–12:30 PM is booked/)).toBeInTheDocument();

    fireEvent.change(screen.getAllByLabelText(/Email Address/)[0], {
      target: { value: 'robin@example.com' },
    });
    await user.click(screen.getByRole('button', { name: 'Join waitlist' }));

    await waitFor(() =>
      expect(join).toHaveBeenCalledWith('2099-12-05T16:30:00.000Z', 'robin@example.com')
    );
    expect(await screen.findByText(/on the waitlist for Sat, Dec 5, 11:30 AM–12:30 PM/)).toBeInTheDocument();
  });

  it('asks for a valid email before joining', async () => {
    const user = userEvent.setup();
    const join = vi.fn();
    renderForm(join);
    await user.click(screen.getByRole('button', { name: /11:30 AM–12:30 PM/ }));
    fireEvent.change(screen.getAllByLabelText(/Email Address/)[0], { target: { value: 'nope' } });
    await user.click(screen.getByRole('button', { name: 'Join waitlist' }));
    expect(await screen.findByText('Please enter a valid email.')).toBeInTheDocument();
    expect(join).not.toHaveBeenCalled();
  });

  it('picking an open hour closes the waitlist form', async () => {
    const user = userEvent.setup();
    renderForm(vi.fn());
    await user.click(screen.getByRole('button', { name: /11:30 AM–12:30 PM/ }));
    await user.click(screen.getByRole('button', { name: /10:00–11:00 AM/ }));
    expect(screen.queryByRole('button', { name: 'Join waitlist' })).toBeNull();
  });
});


describe('RegistrationCheckoutForm — gift cards (#301)', () => {
  const preview = (over: Partial<PreviewGiftCardForClassResponse> = {}) => ({
    last4: '4821',
    balanceCents: 2000,
    classCertificateCoverCents: 0,
    subtotalCents: 5000,
    taxAmountCents: 0,
    totalCents: 5000,
    giftCardAmountCents: 2000,
    leftToPayCents: 3000,
    ...over,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockTokenizeImpl = () => Promise.resolve({ nonce: 'test-nonce' });
    giftCardApi.tokenize.mockImplementation(async () => 'gift-nonce');
  });
  afterEach(() => cleanup());

  function renderForm(
    onPreviewGiftCard?: (
      req: PreviewGiftCardForClassRequest
    ) => Promise<PreviewGiftCardForClassResponse>
  ) {
    const onSubmit = vi.fn().mockResolvedValue({
      registration: {
        pricePaidCents: 5000,
        giftCardLast4: '4821',
        giftCardPaidCents: 2000,
        cardPaidCents: 3000,
      },
      confirmationNumber: 'MS-ABC123',
    } as unknown as CreateRegistrationResponse);
    const onSuccess = vi.fn();
    const onCalculateCost = vi.fn(async (_c: string, q: number) =>
      makeCostResponse(q)
    );
    render(
      <RegistrationCheckoutForm
        publicClass={mockPublicClass}
        squareApplicationId="test-app"
        squareLocationId="test-loc"
        onCalculateCost={onCalculateCost}
        onSubmit={onSubmit}
        onSuccess={onSuccess}
        onPreviewGiftCard={onPreviewGiftCard}
      />
    );
    return { onSubmit, onSuccess, onCalculateCost };
  }

  function fillCustomer() {
    fireEvent.change(screen.getByLabelText(/Full Name/), {
      target: { value: 'Robin Ashfield' },
    });
    fireEvent.change(screen.getByLabelText(/Email Address/), {
      target: { value: 'robin@example.com' },
    });
  }

  async function applyCard(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await screen.findByRole('button', { name: 'Have a gift card or class voucher?' }));
    await waitFor(() => expect(giftCardApi.attach).toHaveBeenCalled());
    await user.click(screen.getByRole('button', { name: 'Apply gift card' }));
  }

  it('offers no gift card and asks the SDK for none without onPreviewGiftCard', async () => {
    renderForm();
    await screen.findByRole('button', { name: /Register & Pay \$50\.00/ });
    expect(screen.queryByText('Have a gift card or class voucher?')).not.toBeInTheDocument();
    expect(capturedEnableGiftCard).toBeUndefined();
    // Shown, exactly as before (false is the default).
    expect(capturedCardHidden).toBeFalsy();
  });

  it('applies a card that partly covers and charges the rest to the card', async () => {
    const user = userEvent.setup();
    const onPreview = vi.fn(async () => preview());
    const { onSubmit, onSuccess } = renderForm(onPreview);
    await applyCard(user);

    expect(await screen.findByText('Gift card ending 4821:')).toBeInTheDocument();
    expect(screen.getByText('−$20.00')).toBeInTheDocument();
    expect(screen.getByText('$30.00')).toBeInTheDocument();
    expect(onPreview).toHaveBeenCalledWith({
      giftCardNonce: 'gift-nonce',
      classId: 'class-1',
      quantity: 1,
      discountCode: undefined,
    });
    expect(capturedTotalCents).toBe(3000);
    expect(capturedCardHidden).toBe(false);

    fillCustomer();
    giftCardApi.tokenize.mockImplementation(async () => 'gift-nonce-2');
    await user.click(screen.getByRole('button', { name: 'Register & Pay $30.00' }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      paymentNonce: 'test-nonce',
      giftCardNonce: 'gift-nonce-2',
    });
    await waitFor(() =>
      expect(onSuccess).toHaveBeenCalledWith(
        expect.objectContaining({
          giftCardLast4: '4821',
          giftCardPaidCents: 2000,
          cardPaidCents: 3000,
        })
      )
    );
  });

  it('shows a gift card error without the status code Square puts on it', async () => {
    const user = userEvent.setup();
    const onPreview = vi.fn(async () => {
      throw new Error('This gift card has no balance left. [400]');
    });
    renderForm(onPreview);
    await applyCard(user);

    expect(
      await screen.findByText('This gift card has no balance left.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/\[400\]/)).not.toBeInTheDocument();
  });

  it('needs no card when the gift card covers it all', async () => {
    const user = userEvent.setup();
    const onTokenize = vi.fn(() => Promise.resolve({ nonce: 'should-not-be-used' }));
    mockTokenizeImpl = onTokenize;
    const { onSubmit } = renderForm(async () =>
      preview({ balanceCents: 9000, giftCardAmountCents: 5000, leftToPayCents: 0 })
    );
    await applyCard(user);

    expect(await screen.findByText('Nothing left to pay')).toBeInTheDocument();
    expect(screen.getByText('$40.00 stays on your card for next time.')).toBeInTheDocument();
    expect(capturedCardHidden).toBe(true);

    fillCustomer();
    await user.click(
      screen.getByRole('button', { name: 'Register with gift card' })
    );
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      paymentNonce: '',
      giftCardNonce: 'gift-nonce',
    });
    expect(onTokenize).not.toHaveBeenCalled();
  });

  it('shows the class voucher cover', async () => {
    const user = userEvent.setup();
    renderForm(async () =>
      preview({
        classCertificateCoverCents: 600,
        giftCardAmountCents: 4400,
        balanceCents: 4400,
        leftToPayCents: 0,
      })
    );
    await applyCard(user);
    expect(await screen.findByText('Class voucher covers:')).toBeInTheDocument();
    expect(screen.getByText('−$6.00')).toBeInTheDocument();
  });

  it('says what is wrong with a card in plain words', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm(async () => {
      throw Object.assign(new Error('This gift card has no money left on it.'), {
        code: 'functions/failed-precondition',
      });
    });
    await applyCard(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This gift card has no money left on it.'
    );
    // Not applied, so paying asks for the full amount by card.
    expect(screen.getByRole('button', { name: 'Register & Pay $50.00' })).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('falls back to a gentle message for a generic failure', async () => {
    const user = userEvent.setup();
    renderForm(async () => {
      throw new Error('internal');
    });
    await applyCard(user);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "We couldn't check that gift card. Please try again."
    );
  });

  it('removes the gift card and goes back to paying in full', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderForm(async () => preview());
    await applyCard(user);
    await user.click(await screen.findByRole('button', { name: 'Remove gift card' }));

    expect(giftCardApi.destroy).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Have a gift card or class voucher?' })).toBeInTheDocument();
    fillCustomer();
    await user.click(screen.getByRole('button', { name: 'Register & Pay $50.00' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty('giftCardNonce');
  });

  it('works the card out again when another person is added', async () => {
    const user = userEvent.setup();
    const onPreview = vi.fn(async (req: PreviewGiftCardForClassRequest) =>
      preview({
        totalCents: 5000 * req.quantity,
        leftToPayCents: 5000 * req.quantity - 2000,
      })
    );
    renderForm(onPreview);
    await applyCard(user);
    await screen.findByText('Gift card ending 4821:');

    await user.click(screen.getByRole('button', { name: 'Add another person' }));
    await waitFor(() =>
      expect(onPreview).toHaveBeenLastCalledWith(
        expect.objectContaining({ quantity: 2 })
      )
    );
    expect(
      await screen.findByRole('button', { name: 'Register & Pay $80.00' })
    ).toBeInTheDocument();
  });
});

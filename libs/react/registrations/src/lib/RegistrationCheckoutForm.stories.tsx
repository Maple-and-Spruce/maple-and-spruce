import type { Meta, StoryObj } from '@storybook/react';
import { expect, fn, userEvent, within } from 'storybook/test';
import type { PublicClass } from '@maple/ts/domain';
import type { CalculateRegistrationCostResponse } from '@maple/ts/firebase/api-types';
import { RegistrationCheckoutForm } from './RegistrationCheckoutForm';
import { installFakeSquare } from './storybook-fake-square';

/**
 * Visual-only stories for RegistrationCheckoutForm.
 *
 * Interaction coverage (empty submit shows errors, invalid email shows error,
 * valid submit proceeds to tokenize) lives in RegistrationCheckoutForm.spec.tsx,
 * which is able to `vi.mock('./SquareCardForm')` — Square's Web Payments SDK
 * loads from a CDN at runtime and cannot be meaningfully exercised in
 * Storybook without adding new module-mock infrastructure to main.ts.
 *
 * These stories cover the visual states the spec doesn't: an open class,
 * a class with limited spots, and a fully-booked class.
 */

const mockPublicClass: PublicClass = {
  id: 'class-001',
  name: 'Introduction to Weaving',
  slug: 'introduction-to-weaving',
  description:
    'Learn the fundamentals of weaving in this beginner-friendly workshop.',
  shortDescription: 'Create your first woven wall hanging.',
  instructorId: 'instructor-001',
  instructorName: 'Sarah Weaver',
  sessions: [{ dateTime: '2030-04-14T10:00:00.000Z' }],
  durationMinutes: 180,
  capacity: 8,
  spotsRemaining: 5,
  priceCents: 7500,
  imageUrl: 'https://picsum.photos/seed/weaving/800/600',
  categoryId: 'cat-fiber',
  categoryName: 'Fiber Arts',
  skillLevel: 'beginner',
  location: 'Maple & Spruce Studio',
};

const mockCostResponse: CalculateRegistrationCostResponse = {
  quantity: 1,
  pricePerItemCents: 7500,
  originalCostCents: 7500,
  discountAmountCents: 0,
  finalCostCents: 7500,
  taxRatePercent: 6,
  taxAmountCents: 450,
  totalCents: 7950,
};

const meta = {
  component: RegistrationCheckoutForm,
  title: 'Registrations/RegistrationCheckoutForm',
  parameters: {
    layout: 'padded',
    // Square loads external scripts which can flake a11y audits; the real
    // risk here is covered by the in-app accessibility review, not Storybook.
    a11y: { disable: true },
  },
  args: {
    publicClass: mockPublicClass,
    squareApplicationId: 'sandbox-sq0idb-placeholder',
    squareLocationId: 'L_PLACEHOLDER',
    env: 'sandbox',
    onCalculateCost: fn(async () => mockCostResponse),
    onSubmit: fn(),
    onSuccess: fn(),
  },
} satisfies Meta<typeof RegistrationCheckoutForm>;

export default meta;
type Story = StoryObj<typeof RegistrationCheckoutForm>;

/**
 * Default checkout form for a class with plenty of spots.
 */
export const Default: Story = {};

/**
 * What the class page's own HTML holds, before the class has loaded: the boxes
 * work, and nothing can be paid.
 */
export const BeforeClassLoads: Story = {
  args: {
    detailsLoading: true,
    offerTexts: true,
    onCalculateCost: fn(() => new Promise<never>(() => undefined)),
    publicClass: {
      id: 'class-001',
      name: '',
      slug: '',
      description: '',
      sessions: [],
      durationMinutes: 0,
      capacity: 3,
      spotsRemaining: 3,
      priceCents: 0,
      skillLevel: 'all-levels',
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText(/Full Name/), 'Robin Ashfield');
    await expect(canvas.getByLabelText(/Full Name/)).toHaveValue('Robin Ashfield');
    await expect(canvas.getByText(/3 spots available/)).toBeVisible();
    await expect(canvas.getByTestId('price-loading')).toHaveAttribute('aria-busy', 'true');
    await expect(canvas.getByRole('button', { name: /Register & Pay/ })).toBeDisabled();
  },
};

/**
 * Class with only one spot remaining — quantity is capped at 1.
 */
export const OneSpotLeft: Story = {
  args: {
    publicClass: {
      ...mockPublicClass,
      spotsRemaining: 1,
    },
  },
};

/**
 * Class that is fully booked — registration blocked with a warning banner.
 */
export const FullyBooked: Story = {
  args: {
    publicClass: {
      ...mockPublicClass,
      spotsRemaining: 0,
    },
  },
};

/**
 * Cost calculation that includes a discount — exercises the discount-applied
 * Alert and the cost summary breakdown.
 */
export const WithDiscountApplied: Story = {
  args: {
    onCalculateCost: fn(async () => ({
      quantity: 1,
      pricePerItemCents: 7500,
      originalCostCents: 7500,
      discountAmountCents: 1500,
      finalCostCents: 6000,
      taxRatePercent: 6,
      taxAmountCents: 360,
      totalCents: 6360,
      discountDescription: 'SAVE20 — 20% off',
    })),
  },
};

/**
 * Multi-attendee preview: opens the form with two attendee rows already
 * added, one with a name + email (so the "Send them confirmation" path is
 * visible) and one left at the default "Additional Person legacy #2" label (so
 * the "remind your friends" path is visible). Use this to eyeball the
 * row-based pattern without clicking through.
 */
export const WithAdditionalAttendees: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    const addButton = canvas.getByRole('button', {
      name: /add another person/i,
    });

    // Two extras: one fully filled, one left as the default placeholder.
    await userEvent.click(addButton);
    await userEvent.click(addButton);

    // Reveal name and email on the first row.
    const updateNameLinks = canvas.getAllByRole('button', {
      name: /update name/i,
    });
    await userEvent.click(updateNameLinks[0]);

    const nameField = canvas.getByLabelText(/^name$/i);
    await userEvent.type(nameField, 'Alice Friend');

    const sendConfirmationCheckboxes = canvas.getAllByRole('checkbox', {
      name: /send them a confirmation email/i,
    });
    await userEvent.click(sendConfirmationCheckboxes[0]);

    const emailField = canvas.getByLabelText(/their email address/i);
    await userEvent.type(emailField, 'alice@example.com');
  },
};

/**
 * Email validation feedback after submit attempt — confirms the per-row
 * helper text + error styling on a malformed email.
 */
export const AttendeeEmailInvalid: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(
      canvas.getByRole('button', { name: /add another person/i })
    );
    await userEvent.click(
      canvas.getByRole('checkbox', {
        name: /send them a confirmation email/i,
      })
    );
    await userEvent.type(
      canvas.getByLabelText(/their email address/i),
      'not-an-email'
    );

    // Trigger validation by attempting Register & Pay.
    const submitButton = canvas.getByRole('button', {
      name: /register & pay/i,
    });
    await userEvent.click(submitButton);
  },
};

const privateHoursClass: PublicClass = {
  ...mockPublicClass,
  id: 'class-hours',
  name: 'Holiday Ornament Party',
  slug: 'holiday-ornament-party',
  format: 'privateHours',
  durationMinutes: 60,
  capacity: 12,
  priceCents: 6000,
  spotsRemaining: 9,
  // Three Saturdays, 10:00, 11:30, 1:00 and 2:30 ET; three hours taken.
  sessions: ['2030-12-07', '2030-12-14', '2030-12-21'].flatMap((day) =>
    ['15:00', '16:30', '18:00', '19:30'].map((t) => ({
      dateTime: `${day}T${t}:00.000Z`,
    }))
  ),
  bookedSlotStarts: [
    '2030-12-07T15:00:00.000Z',
    '2030-12-07T18:00:00.000Z',
    '2030-12-14T16:30:00.000Z',
  ],
};

/**
 * A private-hours class: pick a day and an hour, give a rough group size.
 * Taken hours show as booked and can't be picked.
 */
export const PrivateHours: Story = {
  args: {
    publicClass: privateHoursClass,
    onCalculateCost: fn(async () => ({
      ...mockCostResponse,
      pricePerItemCents: 6000,
      originalCostCents: 6000,
      finalCostCents: 6000,
      taxAmountCents: 360,
      totalCents: 6360,
    })),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: /Sat, Dec 7/ })).toHaveTextContent('2 open');
    await expect(canvas.getByRole('button', { name: /10:00–11:00 AM/ })).toBeDisabled();

    await userEvent.click(canvas.getByRole('button', { name: /Sat, Dec 14/ }));
    const hour = canvas.getByRole('button', { name: /1:00–2:00 PM/ });
    await userEvent.click(hour);
    await expect(hour).toHaveAttribute('aria-pressed', 'true');

    await userEvent.type(canvas.getByLabelText(/People, up to 12/), '8');
    await expect(canvas.queryByText(/Anyone else coming/)).toBeNull();
  },
};

/**
 * A booked hour can be picked to join its waitlist; the form opens under the
 * times and confirms once joined.
 */
export const JoinHourWaitlist: Story = {
  args: {
    publicClass: privateHoursClass,
    onJoinHourWaitlist: fn(async () => ({ added: true })),
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const booked = canvas.getByRole('button', { name: /1:00–2:00 PM/ });
    await expect(booked).toHaveTextContent('Booked · join waitlist');
    await userEvent.click(booked);
    await userEvent.type(canvas.getAllByLabelText(/Email Address/)[0], 'robin@example.com');
    await userEvent.click(canvas.getByRole('button', { name: 'Join waitlist' }));
    await expect(args.onJoinHourWaitlist).toHaveBeenCalledWith(
      '2030-12-07T18:00:00.000Z',
      'robin@example.com'
    );
    await expect(await canvas.findByText(/on the waitlist for Sat, Dec 7, 1:00–2:00 PM/)).toBeInTheDocument();
  },
};

/**
 * Someone was added and the new price has not arrived: the old total is
 * dimmed and cannot be paid.
 */
export const PriceUpdating: Story = {
  beforeEach: ({ args }) => {
    (args.onCalculateCost as ReturnType<typeof fn>)
      .mockReset()
      .mockResolvedValueOnce(mockCostResponse)
      .mockImplementation(() => new Promise(() => undefined));
    return installFakeSquare();
  },
  args: { onCalculateCost: fn() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('button', { name: 'Register & Pay $79.50' });
    await userEvent.click(
      canvas.getByRole('button', { name: 'Add another person' })
    );
    await expect(
      await canvas.findByRole('button', { name: 'Updating price…' })
    ).toBeDisabled();
  },
};

/**
 * The new price could not be loaded: the old total goes away, and paying asks
 * for the price again instead.
 */
export const PriceFailed: Story = {
  beforeEach: ({ args }) => {
    (args.onCalculateCost as ReturnType<typeof fn>)
      .mockReset()
      .mockResolvedValueOnce(mockCostResponse)
      .mockRejectedValue(new Error('offline'));
    return installFakeSquare();
  },
  args: { onCalculateCost: fn() },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('button', { name: 'Register & Pay $79.50' });
    await userEvent.click(
      canvas.getByRole('button', { name: 'Add another person' })
    );
    await canvas.findByRole('button', { name: 'Try again' });
    await expect(canvas.queryByText('Cost Summary')).toBeNull();
    await expect(
      canvas.getByRole('button', { name: 'Update price' })
    ).toBeInTheDocument();
    await expect(args.onSubmit).not.toHaveBeenCalled();
  },
};

/** The texts terms always show; ticking a box turns the phone number into a must. */
export const AsksForTexts: Story = {
  args: { offerTexts: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const box = canvas.getByRole('checkbox', { name: 'Ask me for a review of my class' });
    await expect(box).not.toBeChecked();
    await expect(canvas.getByLabelText('Phone Number (optional)')).not.toBeRequired();
    await expect(canvas.getByText(/Reply STOP to end or HELP/)).toBeVisible();
    await userEvent.click(box);
    await expect(canvas.getByLabelText(/Mobile Number/)).toBeRequired();
    await userEvent.click(box);
    await expect(canvas.getByLabelText('Phone Number (optional)')).not.toBeRequired();
  },
};

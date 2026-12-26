import type { Meta, StoryObj } from '@storybook/react';
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import createCache from '@emotion/cache';
import { CacheProvider } from '@emotion/react';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';
import type { PublicClass } from '@maple/ts/domain';
import type {
  CalculateRegistrationCostResponse,
  CreateRegistrationResponse,
  PreviewGiftCardForClassResponse,
} from '@maple/ts/firebase/api-types';
import {
  RegistrationCheckoutForm,
  type RequiredAgreementTemplate,
} from './RegistrationCheckoutForm';
import { installFakeSquare } from './storybook-fake-square';

/**
 * The short registration form, in the column widths it is used at. The card
 * box is the fake from `storybook-fake-square`; nothing is ever charged.
 */

const publicClass: PublicClass = {
  id: 'class-short',
  name: 'Stained Glass Suncatchers',
  slug: 'stained-glass-suncatchers',
  description: 'Cut, foil and solder a suncatcher to take home.',
  instructorName: 'Olive Thompson',
  sessions: [{ dateTime: '2030-05-14T22:00:00.000Z' }],
  durationMinutes: 180,
  capacity: 8,
  spotsRemaining: 5,
  priceCents: 6000,
  skillLevel: 'all-levels',
  location: 'Maple & Spruce',
} as PublicClass;

const privateHours = {
  ...publicClass,
  id: 'class-short-hours',
  name: 'Holiday Ornament Party',
  format: 'privateHours',
  durationMinutes: 60,
  capacity: 12,
  sessions: [
    { dateTime: '2030-12-07T15:00:00.000Z' },
    { dateTime: '2030-12-07T16:30:00.000Z' },
    { dateTime: '2030-12-07T18:00:00.000Z' },
    { dateTime: '2030-12-08T18:00:00.000Z' },
  ],
  bookedSlotStarts: ['2030-12-07T16:30:00.000Z'],
} as PublicClass;

/** Prices like the server: SAVE10 is 10% off. */
async function price(
  _classId: string,
  quantity: number,
  code?: string
): Promise<CalculateRegistrationCostResponse> {
  const original = 6000 * quantity;
  const discount = code === 'SAVE10' ? original / 10 : 0;
  const final = original - discount;
  return {
    quantity,
    pricePerItemCents: 6000,
    originalCostCents: original,
    discountAmountCents: discount,
    finalCostCents: final,
    taxRatePercent: 6,
    taxAmountCents: final * 0.06,
    totalCents: final * 1.06,
    ...(discount ? { discountDescription: '10% off' } : {}),
  };
}

const giftCard: PreviewGiftCardForClassResponse = {
  last4: '4821',
  balanceCents: 2000,
  classCertificateCoverCents: 0,
  subtotalCents: 6000,
  taxAmountCents: 360,
  totalCents: 6360,
  giftCardAmountCents: 2000,
  leftToPayCents: 4360,
};

/** The column the form sits in, on the class page's cream background. */
function Column({ width, children }: { width: number; children: ReactNode }) {
  return (
    <div style={{ background: '#fbfaf5', padding: 24, minHeight: '100vh' }}>
      <div
        data-testid="column"
        style={{ width, maxWidth: '100%', margin: '0 auto' }}
      >
        {children}
      </div>
    </div>
  );
}

/** Mounts children the way Webflow does, inside a shadow root. */
function InShadow({ children }: { children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<{
    root: ShadowRoot;
    cache: ReturnType<typeof createCache>;
  } | null>(null);
  useLayoutEffect(() => {
    if (!host.current || target) return;
    const root =
      host.current.shadowRoot ?? host.current.attachShadow({ mode: 'open' });
    setTarget({ root, cache: createCache({ key: 'short', container: root }) });
  }, [target]);
  return (
    <>
      <div ref={host} data-testid="shadow-host" />
      {target &&
        createPortal(
          <CacheProvider value={target.cache}>{children}</CacheProvider>,
          target.root
        )}
    </>
  );
}

const meta = {
  component: RegistrationCheckoutForm,
  title: 'Registrations/RegistrationCheckoutForm/Short form',
  parameters: { layout: 'fullscreen', a11y: { disable: true }, width: 296 },
  beforeEach: () => installFakeSquare(),
  decorators: [
    (Story, { parameters }) => (
      <Column width={parameters['width'] as number}>
        <Story />
      </Column>
    ),
  ],
  args: {
    layout: 'short',
    publicClass,
    squareApplicationId: 'sandbox-sq0idb-placeholder',
    squareLocationId: 'L_PLACEHOLDER',
    onCalculateCost: fn(price),
    onSubmit: fn(
      async () =>
        ({
          registration: { pricePaidCents: 6360 },
          confirmationNumber: 'MS-TEST01',
        }) as unknown as CreateRegistrationResponse
    ),
    onSuccess: fn(),
    onPreviewGiftCard: fn(async () => giftCard),
  },
} satisfies Meta<typeof RegistrationCheckoutForm>;

export default meta;
type Story = StoryObj<typeof RegistrationCheckoutForm>;

/** Nothing sticks out sideways, and everything pressable fits a finger. */
async function expectFits(root: HTMLElement | ShadowRoot, column: HTMLElement) {
  const edge = column.getBoundingClientRect();
  for (const el of Array.from(
    root.querySelectorAll<HTMLElement>('button, input, textarea:not([aria-hidden])')
  )) {
    const box = el.getBoundingClientRect();
    if (box.width === 0) continue;
    const name = el.getAttribute('aria-label') ?? el.textContent ?? el.id;
    await expect(box.right, `${name} right edge`).toBeLessThanOrEqual(edge.right + 1);
    await expect(box.left, `${name} left edge`).toBeGreaterThanOrEqual(edge.left - 1);
    if (el.tagName === 'BUTTON') {
      await expect(box.height, `${name} height`).toBeGreaterThanOrEqual(44);
    }
  }
}

/** A 344px phone: name, email, people, price, pay. */
export const Phone: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const pay = await canvas.findByRole('button', { name: 'Pay $63.60' });
    await waitFor(() => expect(pay).toBeEnabled());
    await expect(canvas.queryByLabelText('Discount code')).toBeNull();
    await expect(pay.getBoundingClientRect().height).toBeGreaterThanOrEqual(54);
    await expectFits(canvasElement, canvas.getByTestId('column'));

    await userEvent.type(canvas.getByLabelText('Name'), 'Robin Ashfield');
    await userEvent.type(canvas.getByLabelText('Email'), 'robin@example.com');
    await userEvent.click(pay);
    await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(1));
    await expect(args.onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        customerName: 'Robin Ashfield',
        customerEmail: 'robin@example.com',
        quantity: 1,
        paymentMethod: 'card',
        // Never ticked for them.
        marketingOptIn: false,
      })
    );
  },
};

/** The buyer ticks the box to hear about new classes. */
export const AsksForNewClassEmails: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const pay = await canvas.findByRole('button', { name: 'Pay $63.60' });
    await waitFor(() => expect(pay).toBeEnabled());
    const box = canvas.getByRole('checkbox', { name: /Email me new classes/ });
    await expect(box).not.toBeChecked();
    await userEvent.type(canvas.getByLabelText('Name'), 'Robin Ashfield');
    await userEvent.type(canvas.getByLabelText('Email'), 'robin@example.com');
    await userEvent.click(box);
    await expect(box).toBeChecked();
    await userEvent.click(pay);
    await waitFor(() =>
      expect(args.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ marketingOptIn: true })
      )
    );
  },
};

/** The texts box is not offered until it is turned on. */
export const TextsNotOffered: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('button', { name: 'Pay $63.60' });
    await expect(
      canvas.queryByRole('group', { name: /Text me/ })
    ).not.toBeInTheDocument();
  },
};

/** Ticking either texts box shows the terms and asks for a mobile number. */
export const AsksForTexts: Story = {
  args: { offerTexts: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const pay = await canvas.findByRole('button', { name: 'Pay $63.60' });
    await waitFor(() => expect(pay).toBeEnabled());
    const box = canvas.getByRole('checkbox', { name: 'Class reminders' });
    await expect(box).not.toBeChecked();
    await expect(canvas.queryByText(/Reply STOP/)).not.toBeInTheDocument();
    await userEvent.type(canvas.getByLabelText('Name'), 'Robin Ashfield');
    await userEvent.type(canvas.getByLabelText('Email'), 'robin@example.com');
    await userEvent.click(box);
    await expect(canvas.getByText(/Reply STOP to end or HELP/)).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Terms' })).toHaveAttribute(
      'href',
      'https://mapleandsprucefolkarts.com/text-message-terms'
    );

    await userEvent.click(pay);
    await expect(
      await canvas.findByText('Enter a US mobile number to get texts')
    ).toBeVisible();
    await expect(args.onSubmit).not.toHaveBeenCalled();

    await userEvent.type(canvas.getByLabelText('Mobile number'), '3045550123');
    await userEvent.click(pay);
    await waitFor(() =>
      expect(args.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          textReminderOptIn: true,
          textReviewOptIn: false,
          customerPhone: '(304) 555-0123',
        })
      )
    );
  },
};

/** A gift is for someone else, whose number we do not have: no texts. */
export const NoTextsForAGift: Story = {
  args: { offerTexts: true },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const pay = await canvas.findByRole('button', { name: 'Pay $63.60' });
    await waitFor(() => expect(pay).toBeEnabled());
    await userEvent.click(canvas.getByRole('checkbox', { name: /review of my class/ }));
    await userEvent.click(
      canvas.getByRole('radio', { name: 'Someone else, as a gift' })
    );
    await userEvent.type(canvas.getByLabelText(/Their name/), 'Olive');
    await expect(
      canvas.queryByRole('group', { name: /Text me/ })
    ).not.toBeInTheDocument();
    await expect(canvas.queryByLabelText('Mobile number')).toBeNull();
    await userEvent.type(canvas.getByLabelText('Your name'), 'Robin Ashfield');
    await userEvent.type(canvas.getByLabelText('Your email'), 'robin@example.com');
    await userEvent.click(pay);
    await waitFor(() =>
      expect(args.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          textReminderOptIn: false,
          textReviewOptIn: false,
        })
      )
    );
  },
};

/** The narrowest column: a 320px phone. */
export const SmallestPhone: Story = {
  parameters: { width: 272 },
  play: Phone.play,
};

/** The column on a computer. */
export const Computer: Story = { parameters: { width: 440 }, play: Phone.play };

/** Everything open: extra people, code, phone, note and a gift card. */
export const EverythingOpen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('button', { name: 'Pay $63.60' });
    const more = canvas.getByRole('button', { name: 'One more person' });
    await userEvent.click(more);
    await userEvent.click(more);
    await userEvent.click(canvas.getByRole('button', { name: /Add their names/ }));
    await userEvent.type(canvas.getByLabelText('Person 2 name'), 'Test Friend');
    await userEvent.type(
      canvas.getByLabelText('Person 2 email'),
      'friend@example.com'
    );
    await userEvent.click(canvas.getByRole('button', { name: /Add a discount/ }));
    await userEvent.type(canvas.getByLabelText('Discount code'), 'save10');
    await userEvent.click(canvas.getByRole('button', { name: 'Apply' }));
    await canvas.findByText('10% off applied.');
    await expect(canvas.getByTestId('short-cost-lines')).toHaveTextContent(
      '3 people, $60.00 each'
    );
    await canvas.findByRole('button', { name: 'Pay $171.72' });
    await userEvent.click(canvas.getByRole('button', { name: 'Have a gift card or class voucher?' }));
    await canvas.findByLabelText('Gift card number');
    await expectFits(canvasElement, canvas.getByTestId('column'));
  },
};

/** A seat for someone else: their name goes on the list, and the buyer pays. */
export const GiftToTell: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const pay = await canvas.findByRole('button', { name: 'Pay $63.60' });
    await waitFor(() => expect(pay).toBeEnabled());
    await expect(canvas.getByRole('radio', { name: 'Me' })).toBeChecked();
    await userEvent.click(canvas.getByRole('radio', { name: 'Someone else, as a gift' }));

    // Nothing is sent until we know who it is for.
    await userEvent.type(canvas.getByLabelText('Your name'), 'Robin Ashfield');
    await userEvent.type(canvas.getByLabelText('Your email'), 'robin@example.com');
    await userEvent.click(pay);
    await canvas.findByText('Tell us who the seat is for');
    await expect(args.onSubmit).not.toHaveBeenCalled();

    await userEvent.type(canvas.getByLabelText(/Their name/), 'Olive');
    await userEvent.type(canvas.getByLabelText(/Your message/), 'Have fun!');
    // Kept a surprise by default, so we do not ask for their email.
    await expect(canvas.queryByLabelText(/Their email/)).toBeNull();
    await expectFits(canvasElement, canvas.getByTestId('column'));
    await userEvent.click(pay);
    await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(1));
    await expect(args.onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        customerName: 'Robin Ashfield',
        quantity: 1,
        gift: { recipientName: 'Olive', message: 'Have fun!', sendTo: 'buyer' },
      })
    );
    await expect(args.onSuccess).toHaveBeenCalledWith(
      expect.objectContaining({ gift: { recipientName: 'Olive', sendTo: 'buyer' } })
    );
  },
};

/** Changing one's mind back to "Me" sends an ordinary registration. */
export const GiftEmailedOrNotAtAll: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const pay = await canvas.findByRole('button', { name: 'Pay $63.60' });
    await waitFor(() => expect(pay).toBeEnabled());
    await userEvent.click(canvas.getByRole('radio', { name: 'Someone else, as a gift' }));
    await userEvent.type(canvas.getByLabelText(/Their name/), 'Olive');
    await userEvent.click(canvas.getByRole('radio', { name: 'Email them now' }));
    await userEvent.type(canvas.getByLabelText(/Their email/), 'olive@example.com');
    await userEvent.type(canvas.getByLabelText('Your name'), 'Robin Ashfield');
    await userEvent.type(canvas.getByLabelText('Your email'), 'robin@example.com');
    await userEvent.click(pay);
    await waitFor(() =>
      expect(args.onSubmit).toHaveBeenLastCalledWith(
        expect.objectContaining({
          gift: {
            recipientName: 'Olive',
            sendTo: 'recipient',
            recipientEmail: 'olive@example.com',
          },
        })
      )
    );

    await waitFor(() => expect(pay).toBeEnabled());
    await userEvent.click(canvas.getByRole('radio', { name: 'Me' }));
    await userEvent.click(pay);
    await waitFor(() => expect(args.onSubmit).toHaveBeenCalledTimes(2));
    await expect(args.onSubmit).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ gift: expect.anything() })
    );
  },
};

/** A class that needs a signature: the buyer cannot sign for someone else. */
export const NoGiftWhenASignatureIsNeeded: Story = {
  args: {
    requiredAgreements: [
      { templateId: 't-1', templateVersion: 1, name: 'Waiver', sections: [], supportsMinor: false },
    ] as unknown as RequiredAgreementTemplate[],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByLabelText('Name');
    await expect(canvas.queryByText('Who is this seat for?')).toBeNull();
  },
};

/** Pay pressed with nothing filled in: straight to the name. */
export const MissingAnswers: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const pay = await canvas.findByRole('button', { name: 'Pay $63.60' });
    await waitFor(() => expect(pay).toBeEnabled());
    await userEvent.click(pay);
    await expect(canvas.getByLabelText('Name')).toHaveFocus();
    await expect(canvas.getByText('Name is required')).toBeVisible();
    await expect(args.onSubmit).not.toHaveBeenCalled();
  },
};

/** Part of it paid with a gift card: the button asks for the rest. */
export const GiftCard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('button', { name: 'Have a gift card or class voucher?' })
    );
    await canvas.findByLabelText('Gift card number');
    await userEvent.click(canvas.getByRole('button', { name: 'Apply gift card' }));
    await canvas.findByRole('button', { name: 'Pay $43.60' });
  },
};

/** A private group: pick a day and hour, and a group size box. */
export const PrivateHours: Story = {
  args: {
    publicClass: privateHours,
    onJoinHourWaitlist: fn(async () => ({ added: true })),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByRole('button', { name: 'Pay $63.60' });
    await expect(
      canvas.queryByRole('button', { name: 'One more person' })
    ).toBeNull();
    await userEvent.type(canvas.getByLabelText(/How many in your group/), '8');
    const hour = canvas.getByRole('button', { name: /10:00–11:00 AM/ });
    await userEvent.click(hour);
    await expect(hour).toHaveAttribute('aria-pressed', 'true');
    // Chosen is a light tint with dark text, never the main button's green.
    await waitFor(() =>
      expect(getComputedStyle(hour).backgroundColor).toBe('rgb(238, 241, 230)')
    );
    await expect(getComputedStyle(hour).color).toBe('rgb(74, 55, 40)');
  },
};

/** One seat left: the count cannot go up, and says why. */
export const LastSeat: Story = {
  args: { publicClass: { ...publicClass, spotsRemaining: 1 } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Only 1 seat left.');
    await expect(
      canvas.getByRole('button', { name: 'One more person' })
    ).toBeDisabled();
  },
};

/** The first price has not arrived. */
export const LoadingPrice: Story = {
  args: { onCalculateCost: fn(() => new Promise<never>(() => undefined)) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByLabelText('Loading the price')).toHaveAttribute(
      'aria-busy',
      'true'
    );
  },
};

/** The price could not be loaded: say so and offer to try again. */
export const PriceFailed: Story = {
  args: { onCalculateCost: fn(price) },
  beforeEach: ({ args }) => {
    (args.onCalculateCost as ReturnType<typeof fn>)
      .mockReset()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(price as never);
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }));
    await canvas.findByRole('button', { name: 'Pay $63.60' });
  },
};

/**
 * Inside a shadow root, as on Webflow: the card box, gift card link and pay
 * button are drawn outside it, where only inline styles reach.
 */
export const InWebflowShadowRoot: Story = {
  render: (args) => (
    <InShadow>
      <RegistrationCheckoutForm {...args} />
    </InShadow>
  ),
  play: async ({ canvasElement, args }) => {
    const page = within(canvasElement);
    const pay = await page.findByRole('button', { name: 'Pay $63.60' });
    const root = page.getByTestId('shadow-host').shadowRoot as ShadowRoot;
    const inside = within(root as unknown as HTMLElement);
    await waitFor(() => expect(pay).toBeEnabled());
    await expect(getComputedStyle(pay).backgroundColor).toBe('rgb(79, 97, 67)');
    await expect(pay.getBoundingClientRect().height).toBeGreaterThanOrEqual(54);
    await expectFits(canvasElement, page.getByTestId('column'));
    await expectFits(root, page.getByTestId('column'));

    // The pay button is outside the root and the name is inside it.
    await userEvent.click(pay);
    await waitFor(() =>
      expect(root.activeElement).toBe(inside.getByLabelText('Name'))
    );
    // userEvent types into `document.activeElement`, which is the shadow host.
    fireEvent.change(inside.getByLabelText('Name'), {
      target: { value: 'Robin Ashfield' },
    });
    fireEvent.change(inside.getByLabelText('Email'), {
      target: { value: 'robin@example.com' },
    });
    await userEvent.click(inside.getByRole('button', { name: 'One more person' }));
    await userEvent.click(await page.findByRole('button', { name: 'Pay $127.20' }));
    await waitFor(() =>
      expect(args.onSubmit).toHaveBeenCalledWith(
        expect.objectContaining({ quantity: 2 })
      )
    );
  },
};

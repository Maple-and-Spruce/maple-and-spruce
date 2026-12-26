import type { Meta, StoryObj } from '@storybook/react';
import { expect, userEvent, within } from 'storybook/test';
import type { GetRegistrationStatusResponse } from '@maple/ts/firebase/api-types';
import { RegistrationWidget } from './RegistrationWidget';

/**
 * The page a buyer lands on after paying on Square's hosted checkout.
 *
 * Square sends them back to the class page with `?reg=<registrationId>`. The
 * widget must not trust that param: it asks `publicSite/getRegistrationStatus`,
 * and only a `confirmed` answer earns the "You're Registered!" screen. While the
 * payment webhook is still on its way it says so, and if the lookup fails it
 * falls back to the normal form rather than a dead end.
 *
 * This is the rarest path a family takes (only when the in-page card form can't
 * start), so it is the one most likely to break unnoticed. The server side of
 * it — link, webhook, confirmation — is the emulator test "D: hosted checkout"
 * in `functions-integration-tests-class-square`.
 *
 * ## How this runs without Firebase
 *
 * As in the other widget stories, the stub sits on `window.fetch`, the layer
 * the callable protocol crosses, and `env="emulator"` keeps the client on
 * localhost. `?reg=` is set on the story frame's URL before the widget mounts,
 * and removed again for stories that don't want it.
 */

const CLASS = {
  id: 'class-hosted',
  name: 'Stained Glass Suncatchers',
  slug: 'stained-glass-suncatchers',
  description: 'Cut, foil and solder a suncatcher to take home.',
  sessions: [{ dateTime: '2030-05-14T22:00:00.000Z' }],
  durationMinutes: 180,
  capacity: 8,
  spotsRemaining: 5,
  priceCents: 6000,
  skillLevel: 'all-levels',
  location: 'Maple & Spruce',
};

const CONFIRMED: GetRegistrationStatusResponse = {
  status: 'confirmed',
  confirmation: {
    confirmationNumber: 'MS-HOSTED1',
    className: CLASS.name,
    customerName: 'Robin Ashfield',
    customerEmail: 'robin@example.com',
    quantity: 1,
    pricePaidCents: 6360,
  },
};

/**
 * A class five days out: inside the two weeks, so no free cancellation line.
 * Built from the real clock so it stays five days out whenever this runs.
 */
const SOON_CLASS = {
  ...CLASS,
  id: 'class-soon',
  sessions: [
    { dateTime: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString() },
  ],
};

/**
 * A class that started an hour ago with one seat left: the case that used to
 * show the whole form and then fail at payment. Built from the real clock.
 */
const STARTED_CLASS = {
  ...CLASS,
  id: 'class-started',
  spotsRemaining: 1,
  // What getPublicClass sends once the class has started.
  registrationOpen: false,
  sessions: [{ dateTime: new Date(Date.now() - 60 * 60 * 1000).toISOString() }],
};

/** The class `getPublicClass` returns. */
let currentClass: typeof CLASS & { registrationOpen?: boolean } = CLASS;

/** How many times the widget asked the server to price a booking. */
let costCalls = 0;

/** What `getRegistrationStatus` answers, in order; the last one repeats. */
let statusReplies: Array<GetRegistrationStatusResponse | 'error'> = [];
let statusCalls = 0;

function setReturnParam(reg: string | undefined): void {
  const url = new URL(window.location.href);
  if (reg) url.searchParams.set('reg', reg);
  else url.searchParams.delete('reg');
  window.history.replaceState(window.history.state, '', url);
}

function installStubs(): void {
  statusCalls = 0;
  costCalls = 0;
  window.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    if (url.includes('getPublicClass')) {
      return json({ data: { class: currentClass } });
    }
    if (url.includes('getRequiredAgreementsForClass')) {
      return json({ data: { agreements: [] } });
    }
    if (url.includes('getRegistrationStatus')) {
      const reply =
        statusReplies[Math.min(statusCalls, statusReplies.length - 1)];
      statusCalls++;
      if (reply === 'error') {
        return json(
          { error: { message: 'Unavailable', status: 'UNAVAILABLE' } },
          503,
        );
      }
      return json({ data: reply });
    }
    if (url.includes('calculateRegistrationCost')) {
      costCalls++;
      return json({
        data: {
          quantity: 1,
          pricePerItemCents: 6000,
          originalCostCents: 6000,
          discountAmountCents: 0,
          finalCostCents: 6000,
          taxRatePercent: 6,
          taxAmountCents: 360,
          totalCents: 6360,
        },
      });
    }
    return json({ data: {} });
  }) as typeof window.fetch;
}

type ReturnParameters = {
  /** `?reg=` on the frame URL, or none. */
  reg?: string;
  /** `getRegistrationStatus` replies, in order. */
  statusReplies?: Array<GetRegistrationStatusResponse | 'error'>;
  /** The class to show; defaults to one in 2030 (well before the deadline). */
  publicClass?: typeof CLASS & { registrationOpen?: boolean };
};

const meta: Meta<typeof RegistrationWidget> = {
  title: 'Webflow/RegistrationWidget/Hosted checkout return',
  component: RegistrationWidget,
  parameters: { layout: 'padded', a11y: { disable: true } },
  args: {
    classId: CLASS.id,
    squareAppId: 'sandbox-app',
    squareLocationId: 'LOC1',
    env: 'emulator',
  },
  decorators: [
    (Story, context) => {
      const params = context.parameters as ReturnParameters;
      statusReplies = params.statusReplies ?? [{ status: 'not-found' }];
      currentClass = params.publicClass ?? CLASS;
      setReturnParam(params.reg);
      installStubs();
      return <Story />;
    },
  ],
};
export default meta;

type Story = StoryObj<typeof RegistrationWidget>;

/** The webhook beat the buyer back: straight to the confirmation. */
export const Confirmed: Story = {
  parameters: { reg: 'reg-hosted-1', statusReplies: [CONFIRMED] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("You're Registered!");
    await expect(canvas.getByText(/MS-HOSTED1/)).toBeInTheDocument();
    await expect(canvas.getByText(/robin@example\.com/)).toBeInTheDocument();
    // A buyer who has paid must not be offered the form again.
    await expect(canvas.queryByText(/Your Information/)).toBeNull();

    // Spots left, so they can invite a friend.
    await expect(canvas.getByText('Bring a friend')).toBeInTheDocument();

    // Calendar choices work in any browser, not just ones that open an .ics.
    await userEvent.click(canvas.getByRole('button', { name: /add to calendar/i }));
    const google = await canvas.findByRole('link', { name: 'Google Calendar' });
    await expect(google.getAttribute('href')).toContain(
      encodeURIComponent('Stained Glass Suncatchers').replace(/%20/g, '+')
    );
    await expect(canvas.getByRole('link', { name: 'Outlook' })).toBeInTheDocument();
    // More than two weeks out: the date, and how to ask before it.
    await expect(
      canvas.getByText(/Free cancellation until Tue, Apr 30 at 6:00 PM/)
    ).toBeInTheDocument();
    await expect(
      canvas.getByRole('link', { name: 'cancel online' })
    ).toHaveAttribute(
      'href',
      'https://mapleandsprucefolkarts.com/cancel?confirmation=MS-HOSTED1'
    );
  },
};

/** The buyer took the last spot: no point inviting anyone. */
export const ConfirmedLastSpot: Story = {
  parameters: {
    reg: 'reg-hosted-last',
    statusReplies: [CONFIRMED],
    publicClass: { ...CLASS, spotsRemaining: 0 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("You're Registered!");
    await expect(canvas.queryByTestId('share-class')).toBeNull();
  },
};

/** Booked inside the two weeks: nothing at all about cancelling. */
export const ConfirmedInsideTwoWeeks: Story = {
  parameters: {
    reg: 'reg-hosted-soon',
    statusReplies: [CONFIRMED],
    publicClass: SOON_CLASS,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("You're Registered!");
    await expect(canvas.queryByTestId('free-cancellation-note')).toBeNull();
    await expect(canvas.queryByText(/cancel/i)).toBeNull();
  },
};

/**
 * The buyer is back before Square's webhook: "Confirming your payment…", then
 * the confirmation once the next poll sees it.
 */
export const ConfirmingThenConfirmed: Story = {
  parameters: {
    reg: 'reg-hosted-2',
    statusReplies: [{ status: 'pending' }, CONFIRMED],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Confirming your payment…');
    await expect(canvas.queryByText(/Your Information/)).toBeNull();
    // The widget polls every 3s.
    await canvas.findByText("You're Registered!", undefined, {
      timeout: 8000,
    });
  },
};

/** A seat given as a gift: the screen is about them, and says who was told. */
export const GiftConfirmed: Story = {
  parameters: {
    reg: 'reg-hosted-gift',
    statusReplies: [
      {
        ...CONFIRMED,
        confirmation: {
          ...CONFIRMED.confirmation,
          gift: { recipientName: 'Olive', sendTo: 'buyer' },
        },
      },
    ],
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText("Olive's seat is saved!");
    await expect(canvas.getByText(/We have not told Olive/)).toBeInTheDocument();
    await expect(canvas.queryByText("You're Registered!")).toBeNull();
  },
};

/**
 * The lookup itself fails. The param proves nothing, so the buyer gets the
 * normal form rather than a confirmation that may not be true, or a dead end.
 */
export const LookupFailsFallsBackToForm: Story = {
  parameters: { reg: 'reg-hosted-3', statusReplies: ['error'] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText(/Your Information/);
    await expect(canvas.queryByText("You're Registered!")).toBeNull();
  },
};

/** A `?reg=` for a registration that isn't paid (or doesn't exist): the form. */
export const UnknownRegistrationShowsForm: Story = {
  parameters: { reg: 'reg-unknown', statusReplies: [{ status: 'not-found' }] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText(/Your Information/);
    await expect(canvas.queryByText("You're Registered!")).toBeNull();
  },
};

/** Checkout, more than two weeks out: the free cancellation date by Payment. */
export const CheckoutShowsFreeCancellation: Story = {
  parameters: { statusReplies: [{ status: 'not-found' }] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText(/Your Information/);
    await expect(
      await canvas.findByText(/Free cancellation until Tue, Apr 30 at 6:00 PM/)
    ).toBeInTheDocument();
    await expect(
      canvas.getByText('Cancel before then for a full refund.')
    ).toBeInTheDocument();
  },
};

/** Checkout inside the two weeks: no cancellation line. */
export const CheckoutInsideTwoWeeks: Story = {
  parameters: {
    statusReplies: [{ status: 'not-found' }],
    publicClass: SOON_CLASS,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText(/Your Information/);
    await canvas.findByText('Payment');
    await expect(canvas.queryByTestId('free-cancellation-note')).toBeNull();
  },
};

/**
 * The class has started. The server will not price or take a booking now, so
 * the widget says registration is closed instead of offering the form, and
 * never asks for a price.
 */
export const RegistrationClosedAfterStart: Story = {
  parameters: {
    statusReplies: [{ status: 'not-found' }],
    publicClass: STARTED_CLASS,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Registration is closed');
    await expect(
      canvas.getByRole('link', { name: 'See upcoming classes' })
    ).toHaveAttribute('href', 'https://mapleandsprucefolkarts.com/upcoming-classes');
    await expect(canvas.queryByText(/Your Information/)).toBeNull();
    await expect(costCalls).toBe(0);
  },
};

/** Full and started: closed, not "Join waitlist", since no seat will open. */
export const FullClassAfterStartIsClosedNotWaitlist: Story = {
  parameters: {
    statusReplies: [{ status: 'not-found' }],
    publicClass: { ...STARTED_CLASS, spotsRemaining: 0 },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Registration is closed');
    await expect(
      canvas.queryByRole('button', { name: 'Join waitlist' })
    ).toBeNull();
  },
};

import type { Meta, StoryObj } from '@storybook/react';
import { expect, screen, userEvent, waitFor, within } from 'storybook/test';
import type {
  CancelOwnRegistrationResponse,
  LookupRegistrationForCancellationResponse,
} from '@maple/ts/firebase/api-types';
import { CancelRegistrationWidget } from './CancelRegistrationWidget';

/**
 * The website's /cancel page.
 *
 * Before a class's free cancellation date (two weeks before it) a customer can
 * cancel and be refunded in full. Anything unusual goes to Katie to finish.
 * After the date the page shows the booking and how to reach Katie, and says
 * nothing about cancelling.
 *
 * As in the other widget stories, the stub sits on `window.fetch` and
 * `env="emulator"` keeps the client on localhost.
 */

type Found = Extract<LookupRegistrationForCancellationResponse, { found: true }>;

const BEFORE: Found = {
  found: true,
  className: 'Stained Glass Suncatchers',
  startsAt: '2030-05-14T22:00:00.000Z',
  freeCancellationUntil: '2030-04-30T22:00:00.000Z',
  cancellationRequested: false,
  status: 'confirmed',
  amountPaidCents: 4770,
  refundedCents: 0,
  cancelledBy: 'online',
};

const AFTER: Found = {
  ...BEFORE,
  freeCancellationUntil: undefined,
  cancelledBy: undefined,
};

type Reply<T> = T | 'fails' | 'hangs';

interface Params {
  lookupReply?: Reply<LookupRegistrationForCancellationResponse>;
  cancelReply?: Reply<CancelOwnRegistrationResponse>;
}

let lastLookupBody: unknown;
let cancelBodies: unknown[] = [];

function answer(reply: Reply<unknown>): Promise<Response> | Response {
  if (reply === 'hangs') return new Promise<Response>(() => undefined);
  const headers = { 'Content-Type': 'application/json' };
  return reply === 'fails'
    ? new Response(
        JSON.stringify({ error: { message: 'boom', status: 'INVALID_ARGUMENT' } }),
        { status: 400, headers }
      )
    : new Response(JSON.stringify({ data: reply }), { status: 200, headers });
}

function installStubs({
  lookupReply = BEFORE,
  cancelReply = { outcome: 'cancelled', refundedCents: 4770 },
}: Params): void {
  cancelBodies = [];
  lastLookupBody = undefined;
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    if (url.includes('publicSite/lookupRegistrationForCancellation')) {
      lastLookupBody = body;
      return answer(lookupReply);
    }
    if (
      url.includes('registrationPayments/cancelOwnRegistration') &&
      !body?.data?.__warmup
    ) {
      cancelBodies.push(body);
      return answer(cancelReply);
    }
    return answer({});
  }) as typeof window.fetch;
}

const meta: Meta<typeof CancelRegistrationWidget> = {
  title: 'Webflow/CancelRegistrationWidget',
  component: CancelRegistrationWidget,
  parameters: { layout: 'padded', a11y: { disable: true } },
  args: { env: 'emulator', confirmationNumber: 'ms-abc234' },
  decorators: [
    (Story, context) => {
      installStubs(context.parameters as Params);
      return <Story />;
    },
  ],
};
export default meta;

type Story = StoryObj<typeof CancelRegistrationWidget>;

async function findRegistration(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  await userEvent.type(
    canvas.getByLabelText('Email you registered with'),
    'robin@example.com'
  );
  await userEvent.click(canvas.getByRole('button', { name: 'Find registration' }));
  return canvas;
}

async function askToCancel(canvasElement: HTMLElement) {
  const canvas = await findRegistration(canvasElement);
  await userEvent.click(
    await canvas.findByRole('button', { name: 'Cancel registration' })
  );
  await canvas.findByText('Cancel this registration?');
  return canvas;
}

/** The list opens outside the widget, so it is found on the page. */
async function sayYes(canvas: ReturnType<typeof within>) {
  await userEvent.click(canvas.getByLabelText(/Why are you cancelling/));
  await userEvent.click(
    await screen.findByRole('option', { name: "I can't make that date or time" })
  );
  await userEvent.click(canvas.getByRole('button', { name: 'Yes, cancel it' }));
}

/** Before the date: what they booked, a confirm step, then cancelled. */
export const CancelAndRefund: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await findRegistration(canvasElement);
    await canvas.findByText('Stained Glass Suncatchers');
    // The number from the link is tidied before it is sent.
    await expect(lastLookupBody).toEqual({
      data: { confirmationNumber: 'MS-ABC234', email: 'robin@example.com' },
    });
    await expect(canvas.getByText('$47.70')).toBeInTheDocument();
    await expect(canvas.getByText('Confirmed')).toBeInTheDocument();
    await expect(
      canvas.getByText(/Free cancellation until Tue, Apr 30 at 6:00 PM/)
    ).toBeInTheDocument();

    await userEvent.click(
      canvas.getByRole('button', { name: 'Cancel registration' })
    );
    await canvas.findByText(/We will refund \$47\.70 to the way you paid/);
    // Nothing is sent until they say yes.
    await expect(cancelBodies).toHaveLength(0);

    await sayYes(canvas);
    await canvas.findByText('Your registration is cancelled');
    await waitFor(() =>
      expect(cancelBodies).toEqual([
        {
          data: {
            confirmationNumber: 'MS-ABC234',
            email: 'robin@example.com',
            reason: 'schedule-conflict',
          },
        },
      ])
    );
    await expect(canvas.getByText(/\$47\.70 for Stained Glass/)).toBeInTheDocument();
  },
};

/** The confirm step, as it waits for an answer. */
export const ConfirmStep: Story = {
  play: async ({ canvasElement }) => {
    await askToCancel(canvasElement);
  },
};

/** No reason picked: it asks for one, and nothing is sent. */
export const ReasonNeeded: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await askToCancel(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Yes, cancel it' }));
    await canvas.findByText('Please choose one');
    await expect(cancelBodies).toHaveLength(0);
  },
};

/** Changing their mind sends nothing. */
export const KeepIt: Story = {
  play: async ({ canvasElement }) => {
    const canvas = await askToCancel(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Keep my registration' })
    );
    await canvas.findByRole('button', { name: 'Cancel registration' });
    await expect(cancelBodies).toHaveLength(0);
  },
};

/** While it is being cancelled both buttons are off, so it is sent once. */
export const Cancelling: Story = {
  parameters: { cancelReply: 'hangs' } satisfies Params,
  play: async ({ canvasElement }) => {
    const canvas = await askToCancel(canvasElement);
    await sayYes(canvas);
    await expect(
      await canvas.findByRole('button', { name: 'Cancelling…' })
    ).toBeDisabled();
    await expect(
      canvas.getByRole('button', { name: 'Keep my registration' })
    ).toBeDisabled();
    await expect(canvas.queryByText(/is cancelled/)).toBeNull();
  },
};

/** Something unusual: it says up front that Katie will finish it. */
export const KatieFinishes: Story = {
  parameters: {
    lookupReply: { ...BEFORE, cancelledBy: 'katie' },
    cancelReply: { outcome: 'requested', refundedCents: 0 },
  } satisfies Params,
  play: async ({ canvasElement }) => {
    const canvas = await askToCancel(canvasElement);
    await expect(canvas.getByText(/needs Katie to finish it/)).toBeInTheDocument();
    await sayYes(canvas);
    await canvas.findByText('Katie will finish this for you');
    await expect(canvas.queryByText(/refunded|is cancelled/)).toBeNull();
  },
};

/** Part of the refund went through: says how much, and who does the rest. */
export const PartRefunded: Story = {
  parameters: {
    cancelReply: { outcome: 'requested', refundedCents: 2770 },
  } satisfies Params,
  play: async ({ canvasElement }) => {
    const canvas = await askToCancel(canvasElement);
    await sayYes(canvas);
    await canvas.findByText(/\$27\.70 is on its way back to you, but the rest/);
  },
};

/** Another tab has it, or the last step did not save. */
export const StillWorking: Story = {
  parameters: { cancelReply: { outcome: 'in-progress' } } satisfies Params,
  play: async ({ canvasElement }) => {
    const canvas = await askToCancel(canvasElement);
    await sayYes(canvas);
    await canvas.findByText('We are still working on it');
    await userEvent.click(canvas.getByRole('button', { name: 'Find it again' }));
    await canvas.findByRole('button', { name: 'Find registration' });
  },
};

/** The answer was lost: it does not claim that nothing happened. */
export const CancelAnswerLost: Story = {
  parameters: { cancelReply: 'fails' } satisfies Params,
  play: async ({ canvasElement }) => {
    const canvas = await askToCancel(canvasElement);
    await sayYes(canvas);
    await canvas.findByText(/We could not tell if that went through/);
    await canvas.findByRole('button', { name: 'Find registration' });
  },
};

/** Nothing was paid, so nothing is refunded. */
export const FreeClass: Story = {
  parameters: {
    lookupReply: { ...BEFORE, amountPaidCents: 0 },
    cancelReply: { outcome: 'cancelled', refundedCents: 0 },
  } satisfies Params,
  play: async ({ canvasElement }) => {
    const canvas = await askToCancel(canvasElement);
    await expect(canvas.getByText(/nothing to refund/)).toBeInTheDocument();
    await sayYes(canvas);
    await canvas.findByText(/has been released/);
  },
};

/** After the date: the booking and Katie's contact, nothing about cancelling. */
export const AfterDeadline: Story = {
  parameters: { lookupReply: AFTER } satisfies Params,
  play: async ({ canvasElement }) => {
    const canvas = await findRegistration(canvasElement);
    await canvas.findByText('Stained Glass Suncatchers');
    await expect(canvas.queryByTestId('free-cancellation-note')).toBeNull();
    await expect(
      canvas.queryByRole('button', { name: /cancel/i })
    ).toBeNull();
    await expect(canvas.queryByText(/cancel/i)).toBeNull();
    await expect(
      canvas.getByText(/Questions about your registration/)
    ).toBeInTheDocument();
  },
};

/** Already cancelled and refunded: says so, with nothing to press. */
export const AlreadyRefunded: Story = {
  parameters: {
    lookupReply: { ...AFTER, status: 'refunded', refundedCents: 4770 },
  } satisfies Params,
  play: async ({ canvasElement }) => {
    const canvas = await findRegistration(canvasElement);
    await canvas.findByText('Stained Glass Suncatchers');
    await expect(canvas.getAllByText('Refunded')).toHaveLength(2);
    await expect(canvas.queryByRole('button', { name: /cancel/i })).toBeNull();
  },
};

/** Already with Katie: says so, and offers no second button. */
export const AlreadyRequested: Story = {
  parameters: {
    lookupReply: { ...BEFORE, cancellationRequested: true, cancelledBy: undefined },
  } satisfies Params,
  play: async ({ canvasElement }) => {
    const canvas = await findRegistration(canvasElement);
    await canvas.findByText(/Your cancellation is with Katie/);
    await expect(
      canvas.queryByRole('button', { name: 'Cancel registration' })
    ).toBeNull();
  },
};

/** Looking it up. */
export const LookingUp: Story = {
  parameters: { lookupReply: 'hangs' } satisfies Params,
  play: async ({ canvasElement }) => {
    const canvas = await findRegistration(canvasElement);
    await expect(
      await canvas.findByRole('button', { name: 'Looking…' })
    ).toBeDisabled();
    await expect(canvas.queryByText(/couldn't find/)).toBeNull();
  },
};

/** The lookup failed, which is not the same as not found. */
export const LookupFailed: Story = {
  parameters: { lookupReply: 'fails' } satisfies Params,
  play: async ({ canvasElement }) => {
    const canvas = await findRegistration(canvasElement);
    await canvas.findByText(/Something went wrong looking that up/);
    await expect(canvas.queryByText(/couldn't find/)).toBeNull();
  },
};

/** No match: neutral, and a way back to the form. */
export const NotFound: Story = {
  parameters: { lookupReply: { found: false } } satisfies Params,
  play: async ({ canvasElement }) => {
    const canvas = await findRegistration(canvasElement);
    await canvas.findByText(/couldn't find a registration/);
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await canvas.findByRole('button', { name: 'Find registration' });
  },
};

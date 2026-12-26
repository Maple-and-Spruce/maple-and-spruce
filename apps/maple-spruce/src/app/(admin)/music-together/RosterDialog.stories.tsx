import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, within, userEvent, waitFor } from 'storybook/test';
import type {
  MusicTogetherRegistration,
  MusicTogetherScheduledCharge,
} from '@maple/ts/domain';
import type { GetMusicTogetherRosterResponse } from '@maple/ts/firebase/api-types';
import { RosterDialog } from './RosterDialog';

function reg(
  over: Partial<MusicTogetherRegistration>
): MusicTogetherRegistration {
  return {
    id: 'reg-1',
    sectionId: 'sec-1',
    adultFirstName: 'Jamie',
    adultLastName: 'Rivera',
    parentNames: ['Jamie Rivera'],
    children: [{ name: 'Sky', dob: new Date('2023-04-01T00:00:00Z') }],
    email: 'jamie@example.com',
    phone: '304-555-1212',
    address: '123 Spruce St, Morgantown, WV',
    paymentPlan: 'installments',
    policiesAcceptedAt: new Date('2030-01-01T00:00:00Z'),
    pricePaidCents: 13200,
    squarePaymentId: 'pay-1',
    status: 'confirmed',
    createdAt: new Date('2030-01-01T00:00:00Z'),
    updatedAt: new Date('2030-01-01T00:00:00Z'),
    ...over,
  };
}

function charge(
  status: MusicTogetherScheduledCharge['status']
): MusicTogetherScheduledCharge {
  return {
    id: `chg-${status}`,
    registrationId: 'reg-1',
    sectionId: 'sec-1',
    installmentNumber: 2,
    amountCents: 13200,
    dueAt: new Date('2030-04-30T14:00:00Z'),
    status,
    idempotencyKey: 'mt-charge-chg',
    createdAt: new Date('2030-01-01T00:00:00Z'),
    updatedAt: new Date('2030-01-01T00:00:00Z'),
  };
}

const withFamilies: GetMusicTogetherRosterResponse = {
  // A REAL section, not `{id, name} as never`. The old stub had no sessions,
  // so `mtSectionFirstSessionAt` returned undefined and the refund-policy path
  // was never exercised — which is exactly how a crash in Cancel / refund
  // shipped with these stories green. Dates are Date objects because the hook
  // hydrates before the dialog ever sees them.
  section: {
    id: 'sec-1',
    name: 'Spring 2026',
    sessions: [
      { dateTime: new Date('2030-04-04T14:00:00Z') },
      { dateTime: new Date('2030-04-11T14:00:00Z') },
    ],
    capacityFamilies: 8,
    priceFullCents: 25200,
    installmentPlan: [
      { amountCents: 13200, dueAt: new Date('2030-04-04T14:00:00Z') },
      { amountCents: 13200, dueAt: new Date('2030-04-30T14:00:00Z') },
    ],
    visible: true,
    enrollmentActive: true,
    createdAt: new Date('2030-01-01T00:00:00Z'),
    updatedAt: new Date('2030-01-01T00:00:00Z'),
  },
  waitlist: [
    {
      id: 'dana@example.com',
      sectionId: 'sec-1',
      name: 'Dana Brooks',
      email: 'dana@example.com',
      availability: 'Weekday mornings',
      createdAt: new Date('2030-01-02T00:00:00Z'),
    },
    {
      // Email-only "coming soon" capture — no name.
      id: 'notify@example.com',
      sectionId: 'sec-1',
      email: 'notify@example.com',
      createdAt: new Date('2030-01-03T00:00:00Z'),
    },
  ],
  entries: [
    {
      registration: reg({
        id: 'reg-1',
        parentNames: ['Jamie Rivera'],
        paymentPlan: 'installments',
      }),
      charges: [charge('scheduled')],
      pastDue: false,
    },
    {
      registration: reg({
        id: 'reg-2',
        adultFirstName: 'Pat',
        adultLastName: 'Lee',
        parentNames: ['Pat Lee', 'Sam Lee'],
        children: [
          { name: 'Wren', dob: new Date('2022-01-10T00:00:00Z') },
          { name: 'Ash', dob: new Date('2024-06-05T00:00:00Z') },
        ],
        accommodations: 'Wren has a peanut allergy.',
        notes: 'Prefers the Saturday class if a spot opens.',
        paymentPlan: 'installments',
      }),
      charges: [charge('failed')],
      pastDue: true,
    },
    {
      registration: reg({
        id: 'reg-3',
        parentNames: ['Robin Fox'],
        paymentPlan: 'full',
        pricePaidCents: 25200,
      }),
      charges: [],
      pastDue: false,
    },
  ],
};

const meta = {
  component: RosterDialog,
  title: 'MusicTogether/RosterDialog',
  parameters: { layout: 'centered', a11y: { disable: true } },
  args: { open: true, onClose: fn(), sectionName: 'Spring 2026' },
} satisfies Meta<typeof RosterDialog>;

export default meta;
type Story = StoryObj<typeof RosterDialog>;

/** Three families incl. a past-due one; licensee CSV enabled for the 3 confirmed. */
export const WithFamilies: Story = {
  args: { rosterState: { status: 'success', data: withFamilies } },
};

export const Empty: Story = {
  args: {
    rosterState: {
      status: 'success',
      data: { section: withFamilies.section, entries: [], waitlist: [] },
    },
  },
};

/**
 * While loading, a table-shaped skeleton stands in for the roster so the dialog
 * doesn't collapse to a bare spinner — the column headers stay put and the body
 * fills with shimmer rows. Asserts the skeleton renders and the empty/success
 * copy is absent.
 */
export const Loading: Story = {
  args: { rosterState: { status: 'loading' } },
  play: async () => {
    const canvas = body();
    await waitFor(() =>
      expect(canvas.getByRole('dialog')).toBeInTheDocument()
    );
    // Header structure is preserved during load…
    await expect(canvas.getByText('Parent(s)')).toBeInTheDocument();
    // …and the skeleton placeholder is rendered (MUI Skeleton = .MuiSkeleton-root).
    await expect(
      document.querySelectorAll('.MuiSkeleton-root').length
    ).toBeGreaterThan(0);
    // Not the empty-state nor a real family row.
    await expect(
      canvas.queryByText(/No families enrolled yet/i)
    ).not.toBeInTheDocument();
  },
};

export const ErrorState: Story = {
  args: {
    rosterState: { status: 'error', error: 'Failed to fetch roster' },
  },
};

// ============================================================
// INTERACTIONS (exercised automatically in CI)
// ============================================================

const body = () => within(document.body);

/**
 * Renders the roster and drives the licensee-CSV download. Verifies the
 * past-due badge, a child's DOB, the confirmed count on the button, and that
 * clicking the download triggers an anchor download without error.
 */
export const RostersAndDownloadsCsv: Story = {
  args: { rosterState: { status: 'success', data: withFamilies } },
  play: async ({ args }) => {
    const canvas = body();
    await waitFor(() =>
      expect(canvas.getByRole('dialog')).toBeInTheDocument()
    );

    // Renders enrolled families with past-due, child DOBs, and the internal
    // accommodations/notes column.
    await expect(canvas.getByText('Past due')).toBeInTheDocument();
    await expect(
      canvas.getByText(/Wren \(2022-01-10\)/)
    ).toBeInTheDocument();
    await expect(
      canvas.getByText(/peanut allergy/i)
    ).toBeInTheDocument();

    // Both export buttons count the 3 confirmed families and are enabled.
    const licensee = canvas.getByRole('button', {
      name: /licensee csv[^(]*\(3\)/i,
    });
    const internal = canvas.getByRole('button', {
      name: /internal roster \(3\)/i,
    });
    await expect(licensee).toBeEnabled();
    await expect(internal).toBeEnabled();

    // Clicking either triggers a blob download via a temporary anchor — assert
    // the anchor is created + clicked (spy the prototype so no file saves).
    const clickSpy = fn();
    const orig = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = clickSpy;
    try {
      await userEvent.click(licensee);
      await userEvent.click(internal);
      await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(2));
    } finally {
      HTMLAnchorElement.prototype.click = orig;
    }

    await userEvent.click(canvas.getByRole('button', { name: /close/i }));
    await expect(args.onClose).toHaveBeenCalled();
  },
};

/**
 * Drives the admin cancel/refund flow: open the confirm dialog for a family,
 * override the prefilled policy amount with a partial refund, confirm, and
 * assert the callback fires with the chosen cents. The amount field prefills
 * with the policy refund (paid − $25 fee) since the mock section is pre-class.
 */
export const CancelsWithPartialRefund: Story = {
  args: {
    rosterState: { status: 'success', data: withFamilies },
    onCancelRegistration: fn(async () => ({
      registrationId: 'reg-1',
      status: 'refunded' as const,
      refundCents: 5000,
      refundId: 'ref-1',
      cancelledChargeCount: 1,
    })),
  },
  play: async ({ args }) => {
    const canvas = body();
    await waitFor(() =>
      expect(canvas.getByRole('dialog')).toBeInTheDocument()
    );

    // Open the cancel dialog for the first family.
    await userEvent.click(
      canvas.getByRole('button', {
        name: /cancel registration for Jamie Rivera/i,
      })
    );

    // The amount field prefills with the policy refund ($132.00 − $25 fee).
    const amount = (await waitFor(() =>
      canvas.getByLabelText(/refund amount/i)
    )) as HTMLInputElement;
    await expect(amount).toHaveValue(107);

    // Override with a partial refund of $50.00.
    await userEvent.clear(amount);
    await userEvent.type(amount, '50');

    await userEvent.click(
      canvas.getByRole('button', { name: /confirm cancel/i })
    );

    await waitFor(() =>
      expect(args.onCancelRegistration).toHaveBeenCalledWith('reg-1', 5000)
    );
  },
};

/**
 * The page keeps this dialog mounted. One section's refund message must be
 * gone when the next section's roster opens.
 */
export const ForgetsTheRefundMessageOnClose: Story = {
  args: CancelsWithPartialRefund.args,
  render: function OpenAndClose(args) {
    const [open, setOpen] = useState(true);
    return (
      <>
        <button onClick={() => setOpen(true)}>Next section</button>
        <RosterDialog {...args} open={open} onClose={() => setOpen(false)} />
      </>
    );
  },
  play: async () => {
    const canvas = body();
    await userEvent.click(
      await canvas.findByRole('button', { name: /cancel registration for Jamie Rivera/i })
    );
    await userEvent.click(await canvas.findByRole('button', { name: /confirm cancel/i }));
    await canvas.findByText(/\$50\.00 refunded/);

    await waitFor(() => expect(canvas.queryByText(/confirm cancel/i)).not.toBeInTheDocument());
    // The message has a Close button of its own; the dialog's comes after it.
    await userEvent.click(canvas.getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() => expect(canvas.queryByRole('dialog')).not.toBeInTheDocument());
    await userEvent.click(canvas.getByRole('button', { name: 'Next section' }));
    await canvas.findByRole('dialog');
    await expect(canvas.queryByText(/refunded/)).not.toBeInTheDocument();
  },
};

/**
 * The refund field rejects an amount above what was captured, disabling the
 * confirm button so an over-refund can't be submitted.
 */
export const RejectsOverRefund: Story = {
  args: {
    rosterState: { status: 'success', data: withFamilies },
    onCancelRegistration: fn(async () => ({
      registrationId: 'reg-1',
      status: 'refunded' as const,
      refundCents: 0,
      cancelledChargeCount: 0,
    })),
  },
  play: async ({ args }) => {
    const canvas = body();
    await waitFor(() =>
      expect(canvas.getByRole('dialog')).toBeInTheDocument()
    );

    await userEvent.click(
      canvas.getByRole('button', {
        name: /cancel registration for Jamie Rivera/i,
      })
    );
    const amount = (await waitFor(() =>
      canvas.getByLabelText(/refund amount/i)
    )) as HTMLInputElement;

    // $200 exceeds the $132 captured on this registration.
    await userEvent.clear(amount);
    await userEvent.type(amount, '200');

    // The confirm button is disabled, so the over-refund can't be submitted.
    const confirm = canvas.getByRole('button', { name: /confirm cancel/i });
    await expect(confirm).toBeDisabled();
    await expect(args.onCancelRegistration).not.toHaveBeenCalled();
  },
};

/**
 * The waitlist section lists interested families (a named signup + an
 * email-only "coming soon" capture) and copies their emails to the clipboard.
 */
export const WaitlistAndCopyEmails: Story = {
  args: { rosterState: { status: 'success', data: withFamilies } },
  play: async () => {
    const canvas = body();
    await waitFor(() =>
      expect(canvas.getByRole('dialog')).toBeInTheDocument()
    );

    // Both waitlist entries render (named + email-only), with the count.
    await expect(
      canvas.getByText(/Waitlist \/ Interested families \(2\)/i)
    ).toBeInTheDocument();
    await expect(canvas.getByText('Dana Brooks')).toBeInTheDocument();
    await expect(canvas.getByText('notify@example.com')).toBeInTheDocument();

    // Copy emails writes both addresses to the clipboard. `navigator.clipboard`
    // is a getter-only property in the test browser, so define it (Object.assign
    // throws "Cannot set property clipboard").
    const writeText = fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    await userEvent.click(
      canvas.getByRole('button', { name: /copy emails/i })
    );
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        'dana@example.com, notify@example.com'
      )
    );
  },
};

/** Empty roster disables the CSV export. */
export const EmptyDisablesExport: Story = {
  args: {
    rosterState: {
      status: 'success',
      data: { section: withFamilies.section, entries: [], waitlist: [] },
    },
  },
  play: async () => {
    const canvas = body();
    await waitFor(() =>
      expect(canvas.getByRole('dialog')).toBeInTheDocument()
    );
    await expect(
      canvas.getByRole('button', { name: /licensee csv[^(]*\(0\)/i })
    ).toBeDisabled();
    await expect(
      canvas.getByRole('button', { name: /internal roster \(0\)/i })
    ).toBeDisabled();
  },
};

/**
 * Waiving a scheduled installment (legacy #791 pilot half-off). Drives the full flow:
 * the per-charge Waive button names its amount, the confirm dialog states that
 * nothing is refunded, and the typed reason reaches the callback with the right
 * charge id. Also asserts the button is offered ONLY for a `scheduled` charge —
 * a failed one has to be resolved, not waived.
 */
export const WaivesAScheduledInstallment: Story = {
  args: {
    rosterState: { status: 'success', data: withFamilies },
    onWaiveInstallment: fn(async () => ({
      chargeId: 'chg-scheduled',
      status: 'waived' as const,
      amountCents: 13200,
    })),
  },
  play: async ({ args }) => {
    const canvas = body();
    await waitFor(() =>
      expect(canvas.getByRole('dialog')).toBeInTheDocument()
    );

    // Only the scheduled charge is waivable: Jamie has one, Pat's is `failed`
    // and Robin paid in full, so exactly one Waive button exists.
    const waiveButtons = canvas.getAllByRole('button', { name: /^Waive /i });
    await expect(waiveButtons).toHaveLength(1);
    await expect(
      canvas.getByRole('button', {
        name: /Waive installment 2 for Jamie Rivera/i,
      })
    ).toBeInTheDocument();

    await userEvent.click(waiveButtons[0]);

    // The confirm dialog is explicit that this is not a refund.
    await waitFor(() =>
      expect(canvas.getByText(/Forgive installment 2/i)).toBeInTheDocument()
    );
    await expect(
      canvas.getByText(/Nothing is refunded/i)
    ).toBeInTheDocument();

    await userEvent.type(
      canvas.getByLabelText(/Reason/i),
      'Pilot semester half-off'
    );
    await userEvent.click(
      canvas.getByRole('button', { name: /Confirm waive/i })
    );

    await waitFor(() =>
      expect(args.onWaiveInstallment).toHaveBeenCalledWith(
        'chg-scheduled',
        'Pilot semester half-off'
      )
    );
    // The admin is told the exact amount that will never be taken.
    await waitFor(() =>
      expect(
        canvas.getByText(/\$132\.00 will not be charged/i)
      ).toBeInTheDocument()
    );
  },
};

/** A waived charge reads as deliberately comped, not as a failure or a drop. */
export const ShowsAWaivedCharge: Story = {
  args: {
    rosterState: {
      status: 'success',
      data: {
        section: withFamilies.section,
        waitlist: [],
        entries: [
          {
            registration: reg({
              id: 'reg-waived',
              discountCode: 'PILOTCLASS',
              discountAmountCents: 13200,
            }),
            charges: [charge('waived')],
            pastDue: false,
          },
        ],
      },
    },
    onWaiveInstallment: fn(),
  },
  play: async () => {
    const canvas = body();
    await waitFor(() =>
      expect(canvas.getByRole('dialog')).toBeInTheDocument()
    );

    await expect(canvas.getByText(/#2 \$132\.00 waived/i)).toBeInTheDocument();
    // The redeemed code is visible so a comped family isn't mistaken for one
    // who enrolled before a price change.
    await expect(
      canvas.getByText(/PILOTCLASS \(−\$132\.00\)/i)
    ).toBeInTheDocument();
    // Nothing left to waive.
    await expect(
      canvas.queryByRole('button', { name: /^Waive /i })
    ).not.toBeInTheDocument();
  },
};

/**
 * Opening Cancel / refund on an installment family. This story exists because
 * its absence let a crash ship: the dialog runs the section's sessions through
 * `mtSectionFirstSessionAt` -> `mtRefundCents`, and with the old sessionless
 * stub that path was never reached.
 *
 * It also pins the $25 cancellation fee in the prefill, which is the number an
 * admin must consciously override when the BUSINESS cancels a class rather
 * than the family withdrawing.
 */
export const OpensCancelAndPrefillsThePolicyRefund: Story = {
  args: {
    rosterState: { status: 'success', data: withFamilies },
    onCancelRegistration: fn(async () => ({
      registrationId: 'reg-1',
      status: 'refunded' as const,
      refundCents: 10700,
      cancelledChargeCount: 1,
    })),
  },
  play: async ({ args }) => {
    const canvas = body();
    await waitFor(() =>
      expect(canvas.getByRole('dialog')).toBeInTheDocument()
    );

    await userEvent.click(
      canvas.getByRole('button', {
        name: /Cancel registration for Jamie Rivera/i,
      })
    );

    await waitFor(() =>
      expect(canvas.getByText(/Cancel registration/i)).toBeInTheDocument()
    );

    // Paid $132.00, before the first class: $132 - $25 fee = $107.00.
    const amount = canvas.getByLabelText(/Refund amount/i) as HTMLInputElement;
    await expect(amount.value).toBe('107.00');
    await expect(
      canvas.getByText(/Captured: \$132\.00/)
    ).toBeInTheDocument();

    // An admin can override upward to the full captured amount — what a
    // business-side cancellation calls for.
    await userEvent.clear(amount);
    await userEvent.type(amount, '132.00');
    await userEvent.click(
      canvas.getByRole('button', { name: /Confirm cancel/i })
    );

    await waitFor(() =>
      expect(args.onCancelRegistration).toHaveBeenCalledWith('reg-1', 13200)
    );
  },
};

/**
 * A refund that spanned two payments and stopped after the first. The roster
 * says how much went back, and trying again starts from the original amount.
 */
export const FinishesAnUnfinishedRefund: Story = {
  args: {
    rosterState: {
      status: 'success',
      data: {
        section: withFamilies.section,
        waitlist: [],
        entries: [
          {
            registration: reg({
              refund: {
                requestedCents: 20000,
                accepted: [
                  { squarePaymentId: 'pay-1', squareRefundId: 'ref-1', amountCents: 13200 },
                ],
                error: 'The refund was declined',
              },
            }),
            charges: [{ ...charge('paid'), squarePaymentId: 'pay-2' }],
            pastDue: false,
          },
        ],
      },
    },
    onCancelRegistration: fn(async () => ({
      registrationId: 'reg-1',
      status: 'refunded' as const,
      refundCents: 20000,
      cancelledChargeCount: 0,
    })),
  },
  play: async ({ args }) => {
    const canvas = body();
    await canvas.findByText('Refund unfinished: $132.00 of $200.00 sent');
    await userEvent.click(
      canvas.getByRole('button', { name: /cancel registration for Jamie Rivera/i })
    );
    await canvas.findByText(/An earlier refund did not finish \(The refund was declined\)/);
    await expect(canvas.getByLabelText(/refund amount/i)).toHaveValue(200);
    await userEvent.click(canvas.getByRole('button', { name: /confirm cancel/i }));
    await waitFor(() =>
      expect(args.onCancelRegistration).toHaveBeenCalledWith('reg-1', 20000)
    );
    await canvas.findByText(/\$200\.00 refunded/);
  },
};

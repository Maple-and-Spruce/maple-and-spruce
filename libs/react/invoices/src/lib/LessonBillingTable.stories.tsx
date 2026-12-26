import type { Meta, StoryObj } from '@storybook/react';
import { fn, expect, screen, userEvent, waitFor, within } from 'storybook/test';
import type {
  Instructor,
  Invoice,
  InvoiceLineItem,
  Lesson,
  LessonScheduledCharge,
  RequestState,
} from '@maple/ts/domain';
import { LessonBillingTable } from './LessonBillingTable';

const NOW = new Date('2026-10-05T12:00:00Z');
const at = (iso: string) => new Date(iso);

const lesson = (id: string, iso: string, over: Partial<Lesson> = {}): Lesson => ({
  id,
  studentId: 'stu-1',
  teacherId: 'teacher-1',
  scheduledAt: at(iso),
  durationMinutes: 45,
  status: 'scheduled',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

const charge = (over: Partial<LessonScheduledCharge>): LessonScheduledCharge => ({
  id: 'chg',
  studentId: 'stu-1',
  ruleId: 'rule-standard',
  lessonIds: [],
  amountCents: 4500,
  dueAt: at('2026-10-01T16:00:00Z'),
  status: 'scheduled',
  idempotencyKey: 'lc-0000000000000001',
  createdAt: NOW,
  updatedAt: NOW,
  ...over,
});

const line = (
  description: string,
  cents: number,
  lessonId?: string
): InvoiceLineItem => ({
  id: `line-${description}`,
  description,
  quantity: 1,
  unitAmountCents: cents,
  subtotalCents: cents,
  ...(lessonId ? { lessonId } : {}),
});

const invoice = (over: Partial<Invoice>): Invoice => {
  const lineItems = over.lineItems ?? [line('Violin strings', 2800)];
  return {
    id: 'inv',
    studentId: 'stu-1',
    status: 'sent',
    lineItems,
    totalCents: lineItems.reduce((sum, l) => sum + l.subtotalCents, 0),
    issuedAt: at('2026-09-10T16:00:00Z'),
    createdAt: at('2026-09-10T16:00:00Z'),
    updatedAt: NOW,
    ...over,
  };
};

const lessons = [
  lesson('old', '2026-08-04T20:00:00Z'),
  lesson('sep-1', '2026-09-01T20:00:00Z'),
  lesson('sep-8', '2026-09-08T20:00:00Z'),
  lesson('sep-15', '2026-09-15T20:00:00Z'),
  lesson('sep-22', '2026-09-22T20:00:00Z', { status: 'cancelled' }),
  lesson('sep-29', '2026-09-29T20:00:00Z'),
  lesson('oct-13', '2026-10-13T20:00:00Z'),
];

/** Three lessons paid in one go. */
const block = charge({
  id: 'chg-block',
  ruleId: 'manual',
  status: 'paid',
  amountCents: 13500,
  lessonIds: ['sep-1', 'sep-8', 'sep-15'],
  dueAt: at('2026-08-25T16:00:00Z'),
});
const failedCharge = charge({
  id: 'chg-failed',
  status: 'failed',
  lastError: 'Card declined',
  amountCents: 9900,
  lessonIds: ['sep-29'],
});
const scheduledCharge = charge({
  id: 'chg-next',
  amountCents: 4125,
  lessonIds: ['oct-13'],
  dueAt: at('2026-10-10T16:00:00Z'),
});
const sent = invoice({ id: 'inv-sent' });
const draft = invoice({
  id: 'inv-draft',
  status: 'draft',
  issuedAt: undefined,
  lineItems: [line('Recital fee', 1500)],
});
const paidInvoice = invoice({
  id: 'inv-paid',
  status: 'paid',
  lineItems: [line('45-min lesson on Tue, Sep 29', 4500, 'sep-29')],
  paidAt: at('2026-09-12T16:00:00Z'),
  paymentRecord: { source: 'square-webhook', recordedAt: NOW },
});

const ok = <T,>(data: T): RequestState<T> => ({ status: 'success', data });

const meta = {
  title: 'Invoices/LessonBillingTable',
  component: LessonBillingTable,
  parameters: { layout: 'padded' },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: 1000 }}>
        <Story />
      </div>
    ),
  ],
  args: {
    lessonsState: ok(lessons),
    invoicesState: ok<Invoice[]>([]),
    chargesState: ok<LessonScheduledCharge[]>([]),
    isHope: false,
    hasCard: true,
    instructors: [
      { id: 'teacher-1', name: 'Test Teacher' },
    ] as unknown as Instructor[],
    busy: false,
    now: NOW,
    actions: {
      onMove: fn(),
      onPushBack: fn(),
      onCharge: fn(),
      onInvoice: fn(),
      onCancel: fn(),
      onRestore: fn(),
      onReschedule: fn(),
      onWeather: fn(),
      onInPerson: fn(),
      onDelete: fn(),
    },
    billing: {
      onEditInvoice: fn(),
      onSendInvoice: fn(),
      onRecordPayment: fn(),
      onVoidInvoice: fn(),
      onDeleteInvoice: fn(),
      onCancelCharge: fn(),
      onWaiveCharge: fn(),
      onRetryCharge: fn(),
    },
    onAdd: fn(),
    onNewInvoice: fn(),
  },
} satisfies Meta<typeof LessonBillingTable>;
export default meta;
type Story = StoryObj<typeof LessonBillingTable>;

/** The row dated "Sep 15" (its year included, so not "Sep 1"), or matching text. */
const rowOf = (root: HTMLElement, text: string | RegExp) => {
  const row = within(root)
    .getAllByRole('row')
    .slice(1)
    .find((r) =>
      typeof text === 'string'
        ? r.querySelector('td')?.textContent?.includes(`${text}, 2026`)
        : text.test(r.textContent ?? '')
    );
  if (!row) throw new Error(`No row for ${text}`);
  return row;
};

const openMenu = async (row: HTMLElement): Promise<string[]> => {
  await userEvent.click(within(row).getByRole('button', { name: /^More for/ }));
  const items = await screen.findAllByRole('menuitem');
  return items.map((i) => i.textContent ?? '');
};
const pick = async (name: string) =>
  userEvent.click(await screen.findByRole('menuitem', { name }));

// ---- What the rows say ----------------------------------------------------

/** Everything at once: a block, a failure, a plan, strings, and a draft. */
export const Everything: Story = {
  args: {
    invoicesState: ok([sent, draft]),
    chargesState: ok([block, failedCharge, scheduledCharge]),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Newest first, bills with no lesson in among the lessons by day.
    const dates = canvas
      .getAllByRole('row')
      .slice(1)
      .map((r) => r.querySelector('td')?.textContent?.match(/[A-Z][a-z]{2} \d+/)?.[0]);
    await expect(dates).toEqual([
      'Oct 13', 'Sep 29', 'Sep 22', 'Sep 15', 'Sep 10', 'Sep 10', 'Sep 8', 'Sep 1', 'Aug 4',
    ]);
    await expect(
      canvas.getByText(/1 charge failed, totalling \$99\.00/)
    ).toBeInTheDocument();
  },
};

/** Three lessons paid together show one amount, and point at each other. */
export const OneAmountPerPayment: Story = {
  args: { chargesState: ok([block]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByText('$135.00')).toHaveLength(1);

    const lead = rowOf(canvasElement, 'Sep 15');
    await expect(lead).toHaveTextContent('$135.00');
    await expect(lead).toHaveTextContent('For 3 lessons, Sep 1 to Sep 15');
    await expect(lead).toHaveTextContent('Manual charge, charged Aug 25');

    for (const date of ['Sep 8', 'Sep 1']) {
      const row = rowOf(canvasElement, date);
      await expect(within(row).getByText('Paid')).toBeInTheDocument();
      await expect(row).toHaveTextContent('Same charge as Sep 15');
    }
  },
};

/** A past lesson nobody paid for here is not a debt, so it has no label. */
export const UnpaidPastLessonSaysNothing: Story = {
  args: { chargesState: ok([block]) },
  play: async ({ canvasElement }) => {
    await expect(rowOf(canvasElement, 'Aug 4').textContent).not.toMatch(
      /paid|billed|owed|overdue|invoice|charge/i
    );
  },
};

/** Strings and fees have no lesson to sit on, and must not go missing. */
export const BillsWithNoLesson: Story = {
  args: {
    lessonsState: ok(lessons),
    invoicesState: ok([sent]),
    chargesState: ok([charge({ id: 'chg-gone', lessonIds: ['deleted-1', 'deleted-2'], status: 'paid' })]),
  },
  play: async ({ canvasElement }) => {
    const strings = rowOf(canvasElement, /Violin strings/);
    await expect(strings).toHaveTextContent('No lesson');
    await expect(strings).toHaveTextContent('$28.00');
    await expect(rowOf(canvasElement, /2 deleted/)).toHaveTextContent(
      'For 2 lessons (2 deleted)'
    );
  },
};

/** An invoice for a lesson and something else names the something else. */
export const LessonPlusMaterials: Story = {
  args: {
    invoicesState: ok([
      invoice({
        lineItems: [
          line('45-min lesson on Tue, Sep 29', 4500, 'sep-29'),
          line('Violin strings', 2800),
        ],
      }),
    ]),
  },
  play: async ({ canvasElement }) => {
    const row = rowOf(canvasElement, 'Sep 29');
    await expect(row).toHaveTextContent('$73.00');
    await expect(row).toHaveTextContent('For 1 lesson + Violin strings');
  },
};

const paidBy = (
  id: string,
  source: NonNullable<Invoice['paymentRecord']>['source'],
  over: Partial<Invoice> = {}
) =>
  invoice({
    id,
    status: 'paid',
    paidAt: at('2026-09-12T16:00:00Z'),
    paymentRecord: { source, recordedAt: NOW },
    ...over,
  });

/** How each invoice was paid, kept even when it was voided afterwards (#106). */
export const HowItWasPaid: Story = {
  args: {
    invoicesState: ok([
      paidBy('a', 'square-webhook'),
      paidBy('b', 'venmo-manual', {
        paymentRecord: { source: 'venmo-manual', note: 'for strings', recordedAt: NOW },
      }),
      paidBy('c', 'admin-manual'),
      paidBy('d', 'square-pos'),
      paidBy('e', 'square-manual', { status: 'void' }),
      paidBy('f', 'admin-manual', { paymentRecord: undefined }),
    ]),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const said = (text: string) =>
      expect(canvas.getByText(`Invoice, sent Sep 10, ${text}`)).toBeInTheDocument();
    await said('paid Sep 12 via Square');
    await said('paid Sep 12 via Venmo (for strings)');
    await said('marked paid Sep 12');
    await said('paid Sep 12 in person');
    await said('paid Sep 12');
    await expect(rowOf(canvasElement, /Invoice voided/)).toHaveTextContent(
      'paid Sep 12 by card in Square'
    );
  },
};

/** Why a charge failed or was waived, and why Square refused an invoice. */
export const Reasons: Story = {
  args: {
    invoicesState: ok([
      invoice({ id: 'inv-sync', squareSyncError: 'No email for this family' }),
    ]),
    chargesState: ok([
      failedCharge,
      { ...scheduledCharge, status: 'waived', waivedReason: 'Makeup lesson' },
      charge({ id: 'chg-now', status: 'charging', lessonIds: ['sep-15'] }),
      charge({ id: 'chg-off', status: 'cancelled', lessonIds: ['sep-8'] }),
    ]),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const text of [
      'Card declined',
      'Makeup lesson',
      'Square sync failed: No email for this family',
      'Being charged now',
      'Charge cancelled',
    ]) {
      await expect(canvas.getByText(text)).toBeInTheDocument();
    }
  },
};

/** A lesson billed again after a charge was called off shows both, live first. */
export const BilledAgain: Story = {
  args: {
    chargesState: ok([{ ...failedCharge, status: 'cancelled' }]),
    invoicesState: ok([paidInvoice]),
  },
  play: async ({ canvasElement }) => {
    const text = rowOf(canvasElement, 'Sep 29').textContent ?? '';
    await expect(text.indexOf('$45.00')).toBeGreaterThan(-1);
    await expect(text.indexOf('$45.00')).toBeLessThan(text.indexOf('$99.00'));
  },
};

/** What became of a lesson stays with its date (#209, #210). */
export const LessonNotes: Story = {
  args: {
    lessonsState: ok([
      lesson('rained-off', '2026-09-15T20:00:00Z', {
        status: 'cancelled',
        cancelledFor: 'weather',
      }),
      lesson('credit', '2026-09-22T20:00:00Z', { creditForLessonId: 'rained-off' }),
      lesson('credit-lost', '2026-09-29T20:00:00Z', { creditForLessonId: 'gone' }),
      lesson('online', '2026-10-13T20:00:00Z', { virtual: true }),
    ]),
    replacementOf: (l: Lesson) =>
      l.id === 'rained-off'
        ? lesson('credit', '2026-09-22T20:00:00Z')
        : undefined,
  },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText('Cancelled · Weather · Rescheduled to Sep 22')
    ).toBeInTheDocument();
    await expect(canvas.getByText('Credit for Sep 15')).toBeInTheDocument();
    await expect(canvas.getByText('Credit')).toBeInTheDocument();
    await expect(canvas.getByText('Online')).toBeInTheDocument();

    // A replaced lesson can be neither restored nor credited again.
    await expect(await openMenu(rowOf(canvasElement, 'Sep 15'))).toEqual(['Delete']);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

    await openMenu(rowOf(canvasElement, 'Oct 13'));
    await pick('Make in person');
    await expect(args.actions.onInPerson).toHaveBeenCalled();
  },
};

// ---- What can be done -----------------------------------------------------

/** The lesson's own menu is the one every tab shows. */
export const LessonActions: Story = {
  play: async ({ args, canvasElement }) => {
    await expect(await openMenu(rowOf(canvasElement, 'Oct 13'))).toEqual([
      'Move…', 'Push back a week…', 'Cancel…', 'Weather…', 'Delete',
    ]);
    await pick('Cancel…');
    await expect(args.actions.onCancel).toHaveBeenCalledWith(lessons[6]);

    await expect(await openMenu(rowOf(canvasElement, 'Sep 22'))).toEqual([
      'Reschedule with a credit…', 'Undo cancel', 'Delete',
    ]);
    await pick('Undo cancel');
    await expect(args.actions.onRestore).toHaveBeenCalledWith(lessons[4]);

    await openMenu(rowOf(canvasElement, 'Aug 4'));
    await pick('Charge the card');
    await expect(args.actions.onCharge).toHaveBeenCalledWith(lessons[0]);
  },
};

/**
 * Only a lesson nothing is collecting for can be charged. A waived one still
 * can (#115); a paid or failed one cannot, and the server would refuse.
 */
export const ChargeOnlyWhatIsNotBilled: Story = {
  args: {
    chargesState: ok([
      block,
      failedCharge,
      charge({ id: 'chg-waived', status: 'waived', lessonIds: ['old'] }),
    ]),
  },
  play: async ({ canvasElement }) => {
    const close = async () => {
      await userEvent.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    };
    await expect(await openMenu(rowOf(canvasElement, 'Aug 4'))).toContain('Charge the card');
    await close();
    await expect(await openMenu(rowOf(canvasElement, 'Sep 8'))).not.toContain('Charge the card');
    await close();
    const failedMenu = await openMenu(rowOf(canvasElement, 'Sep 29'));
    await expect(failedMenu).not.toContain('Charge the card');
    await expect(failedMenu).not.toContain('Send an invoice');
  },
};

export const InvoiceWithoutACard: Story = {
  args: { hasCard: false },
  play: async ({ args, canvasElement }) => {
    const items = await openMenu(rowOf(canvasElement, 'Aug 4'));
    await expect(items).not.toContain('Charge the card');
    await pick('Send an invoice');
    await expect(args.actions.onInvoice).toHaveBeenCalledWith(lessons[0]);
  },
};

export const RetryAFailedCharge: Story = {
  args: { chargesState: ok([failedCharge]) },
  play: async ({ args, canvasElement }) => {
    await userEvent.click(
      within(canvasElement).getByRole('button', { name: 'Try again' })
    );
    await expect(args.billing?.onRetryCharge).toHaveBeenCalledWith('chg-failed');
  },
};

/** The server would refuse, as for an inactive student: nothing to press. */
export const RetryLeftOut: Story = {
  args: {
    chargesState: ok([failedCharge]),
    billing: { ...meta.args.billing, onRetryCharge: undefined },
  },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole('button', { name: 'Try again' })
    ).not.toBeInTheDocument();
    // It can still be let go.
    await expect(await openMenu(rowOf(canvasElement, 'Sep 29'))).toContain(
      'Cancel the $99.00 charge…'
    );
  },
};

/** Cancelling cannot be undone, so it asks first. */
export const CancelACharge: Story = {
  args: { chargesState: ok([{ ...block, status: 'scheduled' }]) },
  play: async ({ args, canvasElement }) => {
    // From any lesson it covers, not only the one with the amount.
    await openMenu(rowOf(canvasElement, 'Sep 1'));
    await pick('Cancel the $135.00 charge…');
    const dialog = within(await screen.findByRole('dialog'));
    await expect(
      dialog.getByText(/\$135\.00 for 3 lessons will not be taken/)
    ).toBeInTheDocument();
    await userEvent.click(dialog.getByRole('button', { name: 'Back' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await expect(args.billing?.onCancelCharge).not.toHaveBeenCalled();

    await openMenu(rowOf(canvasElement, 'Sep 1'));
    await pick('Cancel the $135.00 charge…');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Cancel the charge' })
    );
    await expect(args.billing?.onCancelCharge).toHaveBeenCalledWith('chg-block');
  },
};

/** A waiver takes a reason, so a comped block still makes sense later. */
export const WaiveACharge: Story = {
  args: { chargesState: ok([scheduledCharge]) },
  play: async ({ args, canvasElement }) => {
    await openMenu(rowOf(canvasElement, 'Oct 13'));
    await pick('Waive the $41.25 charge…');
    const dialog = within(await screen.findByRole('dialog'));
    const confirm = dialog.getByRole('button', { name: 'Waive $41.25' });
    await expect(confirm).toBeDisabled();
    await userEvent.type(dialog.getByLabelText(/reason/i), ' Makeup lesson ');
    await userEvent.click(confirm);
    await expect(args.billing?.onWaiveCharge).toHaveBeenCalledWith(
      'chg-next',
      'Makeup lesson'
    );
  },
};

export const DraftInvoice: Story = {
  args: { invoicesState: ok([draft]) },
  play: async ({ args, canvasElement }) => {
    const row = rowOf(canvasElement, /Recital fee/);
    await userEvent.click(within(row).getByRole('button', { name: 'Send invoice' }));
    await expect(args.billing?.onSendInvoice).toHaveBeenCalledWith(draft);

    await expect(await openMenu(row)).toEqual([
      'Edit the $15.00 invoice…',
      'Void the $15.00 invoice…',
      'Delete the $15.00 draft…',
    ]);
    await pick('Delete the $15.00 draft…');
    await expect(args.billing?.onDeleteInvoice).toHaveBeenCalledWith(draft);
    await openMenu(row);
    await pick('Edit the $15.00 invoice…');
    await expect(args.billing?.onEditInvoice).toHaveBeenCalledWith(draft);
  },
};

export const SentInvoice: Story = {
  args: { invoicesState: ok([sent]) },
  play: async ({ args, canvasElement }) => {
    const row = rowOf(canvasElement, /Violin strings/);
    for (const [name, source] of [
      ['Paid via Venmo', 'venmo-manual'],
      ['Cash, check, or other', 'admin-manual'],
      ['Paid by card in Square', 'square-manual'],
    ]) {
      await userEvent.click(within(row).getByRole('button', { name: 'Mark paid' }));
      await pick(name);
      await expect(args.billing?.onRecordPayment).toHaveBeenLastCalledWith(sent, source);
      await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    }
    await expect(await openMenu(row)).toEqual([
      'Edit the $28.00 invoice…',
      'Void the $28.00 invoice…',
    ]);
  },
};

/** A paid invoice can only be voided; a voided one is just the record. */
export const PaidAndVoided: Story = {
  args: {
    lessonsState: ok<Lesson[]>([]),
    invoicesState: ok([
      paidBy('paid', 'square-webhook'),
      invoice({ id: 'void', status: 'void', lineItems: [line('Old book', 900)] }),
    ]),
  },
  play: async ({ args, canvasElement }) => {
    await expect(await openMenu(rowOf(canvasElement, /Violin strings/))).toEqual([
      'Void the $28.00 invoice…',
    ]);
    await pick('Void the $28.00 invoice…');
    await expect(args.billing?.onVoidInvoice).toHaveBeenCalled();
    await expect(
      within(rowOf(canvasElement, /Old book/)).queryByRole('button')
    ).not.toBeInTheDocument();
  },
};

/** While something is being saved, nothing else can be pressed. */
export const Busy: Story = {
  args: { busy: true, chargesState: ok([failedCharge]), invoicesState: ok([sent]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Try again' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Mark paid' })).toBeDisabled();
    for (const menu of canvas.getAllByRole('button', { name: /^More for/ })) {
      await expect(menu).toBeDisabled();
    }
  },
};

export const Toolbar: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Add a lesson' }));
    await expect(args.onAdd).toHaveBeenCalled();
    await userEvent.click(canvas.getByRole('button', { name: 'New invoice' }));
    await expect(args.onNewInvoice).toHaveBeenCalled();
  },
};

/** What still needs something, without the history around it. */
export const OnlyOpenBilling: Story = {
  args: {
    chargesState: ok([block, { ...failedCharge, lessonIds: ['sep-22', 'sep-29'] }]),
    invoicesState: ok([sent]),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    // Two bills, though one of them is on two lessons.
    await userEvent.click(canvas.getByLabelText('Only open billing (2)'));
    await expect(canvas.getAllByRole('row').slice(1)).toHaveLength(3);
    await expect(canvas.queryByText('$135.00')).not.toBeInTheDocument();
  },
};

export const NothingOpen: Story = {
  args: { chargesState: ok([block]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByLabelText('Only open billing (0)'));
    await expect(
      canvas.getByText('No open billing. Everything is paid or closed.')
    ).toBeInTheDocument();
  },
};

/** Every action is still in reach at phone width, by scrolling the table. */
export const OnAPhone: Story = {
  args: {
    chargesState: ok([block, failedCharge]),
    invoicesState: ok([sent]),
  },
  decorators: [
    (Story) => (
      <div style={{ width: 343 }}>
        <Story />
      </div>
    ),
  ],
  play: async ({ args, canvasElement }) => {
    const row = rowOf(canvasElement, 'Sep 29');
    const scroller = canvasElement.querySelector('.MuiTableContainer-root') as HTMLElement;
    await expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
    scroller.scrollLeft = scroller.scrollWidth;

    // Drawn inside the visible part, and not underneath the pinned date.
    const menu = within(row).getByRole('button', { name: /^More for/ });
    const box = menu.getBoundingClientRect();
    await expect(box.right).toBeLessThanOrEqual(scroller.getBoundingClientRect().right);
    await userEvent.click(menu);
    await pick('Waive the $99.00 charge…');
    await expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    await expect(args.billing?.onWaiveCharge).not.toHaveBeenCalled();
  },
};

// ---- Hope -----------------------------------------------------------------

/** Hope bills through EMA: no billing column, and nothing to charge. */
export const Hope: Story = {
  args: { isHope: true, billing: undefined, onNewInvoice: undefined },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.queryByRole('columnheader', { name: 'Billing' })
    ).not.toBeInTheDocument();
    await expect(canvas.queryByRole('switch')).not.toBeInTheDocument();
    const items = await openMenu(rowOf(canvasElement, 'Aug 4'));
    await expect(items).toEqual(['Move…', 'Cancel…', 'Weather…', 'Delete']);
  },
};

/** Paid here before they were a Hope student: shown, not changeable. */
export const HopeWithOldBilling: Story = {
  args: {
    isHope: true,
    billing: undefined,
    onNewInvoice: undefined,
    chargesState: ok([block]),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('$135.00')).toBeInTheDocument();
    const items = await openMenu(rowOf(canvasElement, 'Sep 15'));
    await expect(items.some((i) => /charge/i.test(i))).toBe(false);
  },
};

// ---- Loading, errors, empty -----------------------------------------------

/** Lessons alone would look unpaid, so the table waits for the billing too. */
export const LoadingBilling: Story = {
  args: { chargesState: { status: 'loading' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement.querySelector('[aria-busy="true"]')).not.toBeNull();
    await expect(canvas.queryByRole('table')).not.toBeInTheDocument();
    await expect(canvas.queryByRole('button')).not.toBeInTheDocument();
  },
};

/** Hooks start idle: that is not empty. */
export const NotLoadedYet: Story = {
  args: { lessonsState: { status: 'idle' } },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector('[aria-busy="true"]')).not.toBeNull();
    await expect(
      within(canvasElement).queryByText('No lessons yet.')
    ).not.toBeInTheDocument();
  },
};

export const LessonsFailed: Story = {
  args: { lessonsState: { status: 'error', error: 'network down' } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText('Could not load lessons: network down')
    ).toBeInTheDocument();
    await expect(canvas.queryByText('No lessons yet.')).not.toBeInTheDocument();
  },
};

/** The charges are missing, so a blank cell is unknown, and nothing is charged. */
export const ChargesFailed: Story = {
  args: {
    chargesState: { status: 'error', error: 'network down' },
    invoicesState: ok([sent]),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByText(/Could not load card charges: network down/)
    ).toBeInTheDocument();
    await expect(canvas.getAllByText('Not known')).toHaveLength(lessons.length);
    // The invoices that did load are still usable.
    await expect(canvas.getByRole('button', { name: 'Mark paid' })).toBeEnabled();
    await expect(
      canvas.queryByRole('button', { name: 'New invoice' })
    ).not.toBeInTheDocument();
    const items = await openMenu(rowOf(canvasElement, 'Aug 4'));
    await expect(items).toEqual(['Move…', 'Cancel…', 'Weather…', 'Delete']);
  },
};

export const ActionFailed: Story = {
  args: { error: 'Could not stop that charge' },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText('Could not stop that charge')
    ).toBeInTheDocument();
  },
};

export const NoLessons: Story = {
  args: { lessonsState: ok<Lesson[]>([]) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('No lessons yet.')).toBeInTheDocument();
    await expect(canvas.getByRole('button', { name: 'Add a lesson' })).toBeInTheDocument();
  },
};

/** A link to one lesson opens on the page holding it. */
export const ArrivingFromALink: Story = {
  args: {
    lessonsState: ok(
      Array.from({ length: 30 }, (_, i) =>
        lesson(`l-${i}`, new Date(NOW.getTime() - i * 7 * 86_400_000).toISOString())
      )
    ),
    highlightLessonId: 'l-28',
  },
  play: async ({ canvasElement }) => {
    const rows = within(canvasElement).getAllByRole('row').slice(1);
    await expect(rows).toHaveLength(5);
    await expect(rows[3]).toHaveAttribute('aria-current', 'true');
  },
};

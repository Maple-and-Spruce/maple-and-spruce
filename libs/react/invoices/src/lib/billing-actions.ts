import type {
  BillingRecord,
  Invoice,
  LessonScheduledCharge,
  ManualInvoicePaymentSource,
} from '@maple/ts/domain';
import { canStopCharge, isInvoiceDeletable } from '@maple/ts/domain';
import { formatCents, type LessonAction } from '@maple/react/lessons';

/** What the page does about a student's invoices and charges. */
export interface BillingHandlers {
  onEditInvoice: (invoice: Invoice) => void;
  onSendInvoice: (invoice: Invoice) => void;
  /** Records a payment made off Square, or by card in Square. */
  onRecordPayment: (invoice: Invoice, source: ManualInvoicePaymentSource) => void;
  onVoidInvoice: (invoice: Invoice) => void;
  onDeleteInvoice: (invoice: Invoice) => void;
  /** The teaching is not going to happen. */
  onCancelCharge: (chargeId: string) => void;
  /** It happened and the studio is not charging for it. */
  onWaiveCharge: (chargeId: string, reason: string) => void;
  /** Tries a failed charge again. Left out when the server would refuse. */
  onRetryCharge?: (chargeId: string) => void;
}

/**
 * The quieter things to do about a record, for the row's ⋮ menu. The next step
 * (send, mark paid, try again) is a button on the row instead.
 *
 * Each names the amount, because a lesson's own menu also has a Cancel, and a
 * charge can be stopped from any of the lessons it covers.
 */
export function billingMenuActions(
  record: BillingRecord,
  handlers: BillingHandlers,
  ask: (what: 'waive' | 'cancel', charge: LessonScheduledCharge) => void
): LessonAction[] {
  const amount = formatCents(record.amountCents);

  if (record.kind !== 'invoice') {
    const { charge } = record;
    if (!canStopCharge(charge)) return [];
    return [
      { text: `Waive the ${amount} charge…`, run: () => ask('waive', charge) },
      { text: `Cancel the ${amount} charge…`, run: () => ask('cancel', charge) },
    ];
  }

  const { invoice } = record;
  if (invoice.status === 'void') return [];
  const actions: LessonAction[] = [];
  if (invoice.status !== 'paid') {
    actions.push({
      text: `Edit the ${amount} invoice…`,
      run: () => handlers.onEditInvoice(invoice),
    });
  }
  actions.push({
    text: `Void the ${amount} invoice…`,
    run: () => handlers.onVoidInvoice(invoice),
  });
  if (isInvoiceDeletable(invoice)) {
    actions.push({
      text: `Delete the ${amount} draft…`,
      run: () => handlers.onDeleteInvoice(invoice),
      danger: true,
    });
  }
  return actions;
}

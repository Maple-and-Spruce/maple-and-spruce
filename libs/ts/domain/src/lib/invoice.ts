/**
 * Invoice domain types
 *
 * Private-pay invoices for music lesson students. Hope Scholarship
 * students are invoiced externally via the EMA portal and must NOT flow
 * through this entity (guarded at the cloud-function layer, see legacy #282).
 *
 * Line items are inlined on the invoice document rather than sub-collected
 * — invoices typically have at most a few dozen lines, and bundling keeps
 * the read path cheap for the admin list view.
 *
 * Status transitions allowed:
 *   draft  → sent   (stamps issuedAt)
 *   sent   → paid   (stamps paidAt)
 *   draft  → void
 *   sent   → void
 *   paid   → void   (for refunds — refunds themselves are out of scope)
 *
 * `paid` and `void` are otherwise terminal. Drafts may be edited or
 * hard-deleted; sent/paid/void may not be hard-deleted (use `void` to
 * cancel while preserving history).
 */

export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'void';

export const INVOICE_STATUSES: InvoiceStatus[] = [
  'draft',
  'sent',
  'paid',
  'void',
];

export interface InvoiceLineItem {
  /** Client-generated stable id so edits can target the right line. */
  id: string;
  description: string;
  /** Optional FK to the lesson this line covers (when inserted via the
   *  lesson picker); free-form lines leave this unset. */
  lessonId?: string;
  quantity: number;
  unitAmountCents: number;
  subtotalCents: number;
}

/**
 * How the invoice became `paid`. Stamped by the server on the transition
 * into paid so the admin UI can attribute the payment to a specific event:
 *  - `square-webhook`  — the Square `invoice.payment_made` webhook fired.
 *  - `admin-manual`    — a human marked it paid (cash / check / other).
 *  - `venmo-manual`    — a human recorded a Venmo payment they witnessed
 *                        (student scanned the business Venmo QR at a lesson).
 *  - `venmo-import`    — the Venmo statement reconciliation tool matched a
 *                        statement row to this invoice (see legacy #630).
 *  - `square-pos`      — an in-person Square POS lesson sale was attributed to
 *                        this invoice (auto by customer email, or by a human
 *                        from the review queue). See legacy #628.
 *  - `square-manual`   — a human recorded a card payment already taken in
 *                        Square outside the app (dashboard or POS by hand),
 *                        typically lessons paid for before the app tracked them.
 *
 * Venmo Business Profiles have no API/webhook, so Venmo payments are attested
 * by a human (`venmo-manual`) and later confirmed by CSV import
 * (`venmo-import`). See epic #51.
 */
export type InvoicePaymentSource =
  | 'admin-manual'
  | 'square-webhook'
  | 'venmo-manual'
  | 'venmo-import'
  | 'square-pos'
  | 'square-manual';

/**
 * Payment sources a human can record by hand from the UI. Excludes the
 * server-only `square-webhook` and the reconciliation-tool-only
 * `venmo-import`, so a client can never spoof those attributions.
 */
export type ManualInvoicePaymentSource =
  | 'admin-manual'
  | 'venmo-manual'
  | 'square-manual';

export const MANUAL_INVOICE_PAYMENT_SOURCES: ManualInvoicePaymentSource[] = [
  'admin-manual',
  'venmo-manual',
  'square-manual',
];

/** How each hand-recorded payment reads to Katie. */
export const MANUAL_PAYMENT_SOURCE_LABELS: Record<
  ManualInvoicePaymentSource,
  string
> = {
  'admin-manual': 'Cash or check',
  'venmo-manual': 'Venmo',
  'square-manual': 'Card, in Square',
};

export interface InvoicePaymentRecord {
  source: InvoicePaymentSource;
  /** Square payment id when the payment came in via the Square webhook. */
  squarePaymentId?: string;
  /** Free-text detail for off-Square payments — e.g. the payer's Venmo
   *  handle or a confirmation memo. Unset for the Square webhook path. */
  note?: string;
  /** Firebase Auth uid of whoever recorded a manual/Venmo payment
   *  (server-stamped). Unset for the Square webhook path. Powers the future
   *  teacher-attestation audit trail (legacy #631). */
  recordedByUid?: string;
  /** When the payment was recorded (distinct from paidAt which is the
   *  invoice status transition timestamp — typically the same but the
   *  two can differ if the webhook is delayed). */
  recordedAt: Date;
}

export interface Invoice {
  id: string;
  studentId: string;
  status: InvoiceStatus;
  lineItems: InvoiceLineItem[];
  /** Server-computed from lineItems; do not include in write requests. */
  totalCents: number;
  /** Set on the transition draft → sent. */
  issuedAt?: Date;
  /** Set on the transition sent → paid. */
  paidAt?: Date;
  /** How the payment was recorded. Present only for paid invoices. */
  paymentRecord?: InvoicePaymentRecord;
  /** Square Order id created during the sent transition (source of line items in Square). */
  squareOrderId?: string;
  /** Square Invoice id created during the sent transition. */
  squareInvoiceId?: string;
  /**
   * Last Square sync error, if any. Set by the Firestore trigger when it
   * can't successfully send/cancel the Square invoice; cleared on the
   * next successful sync. Admin surfaces this so Katie can retry.
   */
  squareSyncError?: string;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Whether a payment from this source is what closed the Square invoice we sent
 * (#104). Only a payment made on that invoice closes it. Every other source,
 * including card payments taken in Square on a different order, leaves the
 * Square invoice open, so the family could pay a second time and keeps getting
 * reminders until we cancel it.
 *
 * A `Record`, so adding a payment source does not compile until someone
 * decides this for it.
 */
const PAID_ON_THE_SQUARE_INVOICE: Record<InvoicePaymentSource, boolean> = {
  // The hosted invoice page itself.
  'square-webhook': true,
  // Cash, check or other.
  'admin-manual': false,
  'venmo-manual': false,
  'venmo-import': false,
  // A register sale is its own Square order; the invoice's order is untouched.
  'square-pos': false,
  // Usually a separate card sale. If it was taken on the invoice, Square
  // already has the invoice as paid and there is nothing to cancel.
  'square-manual': false,
};

export function wasPaidOnSquareInvoice(
  record: Pick<InvoicePaymentRecord, 'source'> | undefined
): boolean {
  return record !== undefined && PAID_ON_THE_SQUARE_INVOICE[record.source];
}

/**
 * The family should no longer be able to pay this invoice in Square: it is
 * settled some other way, or it was voided.
 */
export function shouldCloseSquareInvoice(
  invoice: Pick<Invoice, 'status' | 'squareInvoiceId' | 'paymentRecord'>
): boolean {
  if (!invoice.squareInvoiceId) return false;
  if (invoice.status !== 'paid' && invoice.status !== 'void') return false;
  return !wasPaidOnSquareInvoice(invoice.paymentRecord);
}

/** What Katie reads when Square took money for an invoice settled elsewhere. */
export function squareAlsoPaidMessage(
  invoice: Pick<Invoice, 'paymentRecord'>,
  amount: 'all' | 'part' = 'all'
): string {
  if (amount === 'part') {
    return 'Square took part of the payment for this invoice before it was closed. Check whether to refund it.';
  }
  if (!invoice.paymentRecord) {
    return 'Square took a payment for this invoice, but it was voided here. Check whether to refund it.';
  }
  if (invoice.paymentRecord.source === 'square-manual') {
    return 'Square shows this invoice as paid too. If that is the card payment recorded here, all is well. If not, the family paid twice.';
  }
  return 'Square also took a payment for this invoice. The family may have paid twice.';
}

/** Input for creating a new invoice. Server stamps totalCents + timestamps. */
export type CreateInvoiceInput = {
  studentId: string;
  status?: InvoiceStatus; // defaults to 'draft' server-side
  lineItems: InvoiceLineItem[];
  notes?: string;
  /**
   * With `status: 'paid'`: the family has already paid, off Square (cash,
   * check or Venmo), and this is the record of it. Created paid, it never
   * reaches Square, so nobody is emailed a bill they have already settled.
   * Defaults to `admin-manual` (cash or check).
   */
  paidWith?: ManualInvoicePaymentSource;
};

/** Input for updating an invoice. Partial everything except id. */
export type UpdateInvoiceInput = {
  id: string;
  status?: InvoiceStatus;
  lineItems?: InvoiceLineItem[];
  notes?: string;
};

/**
 * Compute a single line's subtotal. Truncates fractional cents to match
 * how we'd round currency anyway.
 */
export function computeLineSubtotal(line: {
  quantity: number;
  unitAmountCents: number;
}): number {
  return Math.round(line.quantity * line.unitAmountCents);
}

/** Sum line subtotals into the invoice total. */
export function computeInvoiceTotalCents(
  lineItems: Array<{ quantity: number; unitAmountCents: number }>
): number {
  return lineItems.reduce(
    (sum, line) => sum + computeLineSubtotal(line),
    0
  );
}

/**
 * Validate a status transition; returns true if allowed. This is the
 * source of truth — both server-side guards and UI enablement should use
 * it so the rules can't drift.
 */
export function isInvoiceStatusTransitionAllowed(
  from: InvoiceStatus,
  to: InvoiceStatus
): boolean {
  if (from === to) return true;

  switch (from) {
    case 'draft':
      return to === 'sent' || to === 'void';
    case 'sent':
      return to === 'paid' || to === 'void' || to === 'draft';
    case 'paid':
      return to === 'void';
    case 'void':
      return false;
    default:
      return false;
  }
}

/** Invoices are hard-deletable only while still a draft. */
export function isInvoiceDeletable(invoice: Pick<Invoice, 'status'>): boolean {
  return invoice.status === 'draft';
}

/**
 * Every lesson a live invoice already asks the family to pay for.
 *
 * One definition, because two subsystems answer "has this lesson been billed?"
 * and they must not disagree: the charge planner (which must never card-charge
 * a lesson that is on an invoice) and the Needs Attention panel (which lists
 * taught lessons nobody has billed).
 *
 * Void invoices are excluded — a voided invoice is a cancelled ask, and its
 * lessons are owed again.
 */
export function invoicedLessonIds(
  invoices: Array<Pick<Invoice, 'status' | 'lineItems'>>
): Set<string> {
  const ids = new Set<string>();
  for (const invoice of invoices) {
    if (invoice.status === 'void') continue;
    for (const line of invoice.lineItems) {
      if (line.lessonId) ids.add(line.lessonId);
    }
  }
  return ids;
}

/**
 * Split a total into `count` whole-cent parts that add back up exactly, the
 * odd cents going to the first parts. For recording what a family actually
 * paid for several lessons when it was not the per-lesson rate.
 */
export function splitCentsEvenly(totalCents: number, count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor(totalCents / count);
  const extra = totalCents - base * count;
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}

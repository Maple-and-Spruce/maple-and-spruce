/**
 * invoices: private-pay music lesson invoices, as one Cloud Function in
 * `maple-core` (ADR-029, #72). Hope Scholarship students are refused here: they
 * are invoiced through the EMA portal.
 *
 * Teachers read invoices, and may record a payment on one for a lesson they
 * taught, which the handler checks. Everything else is admin-only.
 *
 * These write our records. `syncInvoiceToSquare` sends or cancels the invoice
 * in Square when the record changes, and Square's webhook marks it paid.
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts` reads
 * `requiringRole` off the AST and cannot see through a helper.
 */
import { Functions, Role } from '@maple/firebase/functions';
import { invoicesApi } from '@maple/ts/firebase/api-contract';
import { createInvoice } from './create-invoice';
import { deleteInvoice } from './delete-invoice';
import { getInvoices } from './get-invoices';
import { recordInvoicePayment } from './record-invoice-payment';
import { updateInvoice } from './update-invoice';

export const invoices = Functions.router(invoicesApi, {
  /** Invoices, newest first, optionally one student's or one status. */
  getInvoices: Functions.endpoint
    .requiringRole([Role.Admin, Role.LessonTeacher])
    .asRoute(getInvoices),

  /** Refused if a lesson on it is already charged or on another live invoice. */
  createInvoice: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(createInvoice),

  updateInvoice: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(updateInvoice),

  /** Drafts only. A sent one is voided, so its history stays. */
  deleteInvoice: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(deleteInvoice),

  /** Cash, check or Venmo taken in person. Safe to repeat. */
  recordInvoicePayment: Functions.endpoint
    .requiringRole([Role.Admin, Role.LessonTeacher])
    .asRoute(recordInvoicePayment),
});

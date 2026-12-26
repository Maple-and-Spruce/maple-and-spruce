/**
 * Which portal-settled invoices are still open in Square, and closing them.
 * Square is passed in, so this is tested without it.
 * See `close-settled-square-invoices.ts`.
 */
import { shouldCloseSquareInvoice, type Invoice } from '@maple/ts/domain';
import type { InvoicesService } from '@maple/firebase/square';

export type SettledInvoice = Pick<
  Invoice,
  'id' | 'status' | 'squareInvoiceId' | 'paymentRecord'
>;

export interface CloseResult {
  id: string;
  portalStatus: string;
  /** Square's status before anything was changed. */
  squareStatus?: string;
  result: 'open' | 'closed' | 'square-has-money' | 'error';
  error?: string;
}

const OPEN = ['SCHEDULED', 'UNPAID', 'PARTIALLY_PAID', 'PAYMENT_PENDING'];
const HOLDS_MONEY = ['PAID', 'PARTIALLY_REFUNDED'];

/**
 * One result per invoice that needs a look; the ones already closed in Square
 * are left out. Without `apply` it only reads.
 */
export async function closeSettledSquareInvoices(
  invoices: SettledInvoice[],
  square: Pick<InvoicesService, 'getInvoiceState' | 'cancelInvoice'>,
  apply: boolean
): Promise<CloseResult[]> {
  const results: CloseResult[] = [];
  for (const invoice of invoices) {
    if (!shouldCloseSquareInvoice(invoice) || !invoice.squareInvoiceId) continue;
    const base: Pick<CloseResult, 'id' | 'portalStatus' | 'squareStatus'> = {
      id: invoice.id,
      portalStatus: invoice.status,
    };
    try {
      const { status } = await square.getInvoiceState(invoice.squareInvoiceId);
      base.squareStatus = status;
      if (status && HOLDS_MONEY.includes(status)) {
        // Paid here with no record of how: Square is how it was paid.
        if (invoice.status === 'paid' && !invoice.paymentRecord) continue;
        results.push({ ...base, result: 'square-has-money' });
      } else if (status && OPEN.includes(status)) {
        const outcome = apply
          ? await square.cancelInvoice(invoice.squareInvoiceId)
          : undefined;
        results.push({
          ...base,
          result:
            outcome === undefined
              ? 'open'
              : outcome === 'closed'
                ? 'closed'
                : 'square-has-money',
        });
      }
    } catch (error) {
      results.push({
        ...base,
        result: 'error',
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return results;
}

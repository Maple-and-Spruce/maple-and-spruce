import { describe, expect, it, vi } from 'vitest';
import {
  closeSettledSquareInvoices,
  type SettledInvoice,
} from './close-settled-square-invoices-core';

const settled = (
  id: string,
  over: Partial<SettledInvoice> = {}
): SettledInvoice => ({
  id,
  status: 'paid',
  squareInvoiceId: `SQ-${id}`,
  paymentRecord: { source: 'venmo-manual', recordedAt: new Date() },
  ...over,
});

function makeSquare(statuses: Record<string, string>) {
  return {
    getInvoiceState: vi.fn(async (id: string) => {
      if (!statuses[id]) throw new Error('Invoice not found');
      return { status: statuses[id] as 'UNPAID', version: 1 };
    }),
    cancelInvoice: vi.fn(async () => 'closed' as const),
  };
}

describe('closeSettledSquareInvoices', () => {
  const invoices = [
    settled('open'),
    settled('voided', { status: 'void' }),
    settled('done'),
    settled('twice'),
    settled('gone'),
    settled('old-paid', { paymentRecord: undefined }),
    settled('via-square', {
      paymentRecord: { source: 'square-webhook', recordedAt: new Date() },
    }),
    settled('never-sent', { squareInvoiceId: undefined }),
    settled('unpaid', { status: 'sent', paymentRecord: undefined }),
  ];
  const statuses = {
    'SQ-open': 'UNPAID',
    'SQ-voided': 'UNPAID',
    'SQ-done': 'CANCELED',
    'SQ-twice': 'PAID',
    'SQ-old-paid': 'PAID',
  };
  const summary = (results: Array<{ id: string; result: string }>) =>
    results.map((r) => `${r.id}:${r.result}`);

  it('lists without cancelling by default', async () => {
    const square = makeSquare(statuses);
    const results = await closeSettledSquareInvoices(invoices, square, false);
    expect(summary(results)).toEqual([
      'open:open',
      'voided:open',
      'twice:square-has-money',
      'gone:error',
    ]);
    expect(square.cancelInvoice).not.toHaveBeenCalled();
  });

  it('cancels only the open ones with apply', async () => {
    const square = makeSquare(statuses);
    const results = await closeSettledSquareInvoices(invoices, square, true);
    expect(square.cancelInvoice.mock.calls).toEqual([['SQ-open'], ['SQ-voided']]);
    expect(summary(results)).toContain('open:closed');
  });

  it('reports an invoice paid just before it was cancelled', async () => {
    const square = makeSquare({ 'SQ-open': 'UNPAID' });
    square.cancelInvoice.mockResolvedValue('paid' as never);
    const results = await closeSettledSquareInvoices([settled('open')], square, true);
    expect(summary(results)).toEqual(['open:square-has-money']);
  });
});

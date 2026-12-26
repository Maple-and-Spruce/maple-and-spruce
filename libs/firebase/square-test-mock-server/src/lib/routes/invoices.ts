/**
 * Square Invoices API mock routes, for `syncInvoiceToSquare`.
 *
 * Real behaviour kept, because the sync depends on it:
 * - every change bumps the version, and a cancel or publish naming an older one
 *   is refused;
 * - only a SCHEDULED, UNPAID or PARTIALLY_PAID invoice can be cancelled;
 * - a reused idempotency key returns the first invoice.
 * @see https://developer.squareup.com/docs/invoices-api/cancel-delete-invoices
 */
import type { SquareMockServer } from '../square-mock-server';

interface MockInvoice {
  id: string;
  version: number;
  status: string;
  [field: string]: unknown;
}

const invoices = new Map<string, MockInvoice>();
const invoiceIdByKey = new Map<string, string>();
let invoiceCounter = 0;

const CANCELLABLE = ['SCHEDULED', 'UNPAID', 'PARTIALLY_PAID'];

function refuse(status: number, code: string, detail: string) {
  return {
    status,
    body: { errors: [{ category: 'INVALID_REQUEST_ERROR', code, detail }] },
  };
}

function change(invoice: MockInvoice, status: string) {
  invoice.status = status;
  invoice.version++;
  return { status: 200, body: { invoice } };
}

export function registerInvoiceRoutes(server: SquareMockServer): void {
  server.post('/v2/invoices', (req) => {
    const body = req.body as Record<string, unknown>;
    const key = body['idempotency_key'] as string | undefined;
    const existing = key ? invoiceIdByKey.get(key) : undefined;
    if (existing) {
      return { status: 200, body: { invoice: invoices.get(existing) } };
    }

    // Unique across runs: a reset must not hand a new invoice an old id.
    const id = `mock-invoice-${Date.now()}-${++invoiceCounter}`;
    const invoice: MockInvoice = {
      ...(body['invoice'] as Record<string, unknown>),
      id,
      version: 0,
      status: 'DRAFT',
    };
    invoices.set(id, invoice);
    if (key) invoiceIdByKey.set(key, id);
    return { status: 200, body: { invoice } };
  });

  server.get('/v2/invoices/:invoiceId', (req) => {
    const invoice = invoices.get(req.params['invoiceId']);
    if (!invoice) return refuse(404, 'NOT_FOUND', 'Invoice not found');
    return { status: 200, body: { invoice } };
  });

  server.post('/v2/invoices/:invoiceId/publish', (req) => {
    const invoice = invoices.get(req.params['invoiceId']);
    if (!invoice) return refuse(404, 'NOT_FOUND', 'Invoice not found');
    if ((req.body as Record<string, unknown>)['version'] !== invoice.version) {
      return refuse(400, 'VERSION_MISMATCH', 'Invoice version is out of date');
    }
    invoice['public_url'] = `https://squareupsandbox.com/pay-invoice/${invoice.id}`;
    return change(invoice, 'UNPAID');
  });

  server.post('/v2/invoices/:invoiceId/cancel', (req) => {
    const invoice = invoices.get(req.params['invoiceId']);
    if (!invoice) return refuse(404, 'NOT_FOUND', 'Invoice not found');
    if (!CANCELLABLE.includes(invoice.status)) {
      return refuse(
        400,
        'BAD_REQUEST',
        `An invoice in the ${invoice.status} state cannot be canceled`
      );
    }
    if ((req.body as Record<string, unknown>)['version'] !== invoice.version) {
      return refuse(400, 'VERSION_MISMATCH', 'Invoice version is out of date');
    }
    return change(invoice, 'CANCELED');
  });

  // Test control: the family pays on the hosted page.
  server.post('/_mock/invoices/:invoiceId/pay', (req) => {
    const invoice = invoices.get(req.params['invoiceId']);
    if (!invoice) return refuse(404, 'NOT_FOUND', 'Invoice not found');
    return change(invoice, 'PAID');
  });
}

export function resetInvoices(): void {
  invoices.clear();
  invoiceIdByKey.clear();
}

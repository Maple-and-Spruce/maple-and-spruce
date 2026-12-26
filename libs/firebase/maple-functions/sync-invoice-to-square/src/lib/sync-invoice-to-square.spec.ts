import { describe, it, expect, vi, beforeEach } from 'vitest';

const reportSyncFailureMock = vi.hoisted(() => vi.fn());
vi.mock('@maple/firebase/sync-alerts', () => ({
  reportSyncFailure: reportSyncFailureMock,
}));

/**
 * Unit tests for the sync-invoice-to-square Firestore trigger.
 *
 * We mock the trigger's firebase wrappers so the exported handler runs
 * directly, plus mock the Square client / repositories to verify the
 * orchestration logic around status transitions:
 *  - draft → sent: send via Square, stamp ids
 *  - void, or paid any way but on the Square invoice: cancel on Square
 *  - everything else: no-op
 *
 * Also covers error handling: sync failures persist `squareSyncError`
 * on the invoice rather than throwing (the trigger must return cleanly
 * or Firestore will retry the event forever).
 */

const mocks = vi.hoisted(() => {
  return {
    // Firestore trigger — return the handler directly so we can invoke it
    onDocumentWritten: vi.fn(),
    // Repositories
    studentFindById: vi.fn(),
    invoiceFindById: vi.fn(),
    markSquareSynced: vi.fn(),
    recordSquareSyncError: vi.fn(),
    // Square
    sendInvoice: vi.fn(),
    cancelInvoice: vi.fn(),
  };
});

vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: vi.fn((_config, handler) => {
    mocks.onDocumentWritten(_config, handler);
    return handler;
  }),
}));

vi.mock('firebase-functions/params', () => ({
  defineSecret: vi.fn((name: string) => ({
    name,
    value: () => `mock-${name}`,
  })),
  defineString: vi.fn((name: string) => ({
    name,
    value: () => `mock-${name}`,
  })),
}));

vi.mock('@maple/firebase/database', () => ({
  InvoiceRepository: {
    findById: mocks.invoiceFindById,
    markSquareSynced: mocks.markSquareSynced,
    recordSquareSyncError: mocks.recordSquareSyncError,
  },
  StudentRepository: {
    findById: mocks.studentFindById,
  },
}));

vi.mock('@maple/firebase/square', () => {
  return {
    Square: class MockSquare {
      locationId = 'LW0MMBZ';
      invoicesService = {
        sendInvoice: mocks.sendInvoice,
        cancelInvoice: mocks.cancelInvoice,
      };
    },
    SQUARE_SECRET_NAMES: ['SQUARE_ACCESS_TOKEN'] as const,
    SQUARE_STRING_NAMES: ['SQUARE_ENV', 'SQUARE_LOCATION_ID', 'SALES_TAX_RATE'] as const,
  };
});

// Import after mocks
import { syncInvoiceToSquare } from './sync-invoice-to-square';

type Handler = (event: unknown) => Promise<void>;
const handler = syncInvoiceToSquare as unknown as Handler;

function makeSnap(
  exists: boolean,
  data?: Record<string, unknown>,
  id = 'inv-1'
): unknown {
  return {
    id,
    exists,
    data: () => (exists ? data : undefined),
  };
}

const baseSent = {
  studentId: 'student-1',
  status: 'sent',
  lineItems: [
    {
      id: 'line-1',
      description: 'April tuition',
      quantity: 4,
      unitAmountCents: 3250,
      subtotalCents: 13000,
    },
  ],
  totalCents: 13000,
  issuedAt: new Date('2026-04-20T10:00:00Z'),
  createdAt: new Date('2026-04-20T10:00:00Z'),
  updatedAt: new Date('2026-04-20T10:00:00Z'),
};

const sampleStudent = {
  id: 'student-1',
  name: 'Olive Thompson',
  instrument: 'violin',
  isAdultStudent: false,
  primaryTeacherId: 'instructor-1',
  isHopeScholarship: false,
  primaryContactName: 'Rita Thompson',
  primaryContactEmail: 'rita@example.com',
  primaryContactPhone: '555-111-2222',
  status: 'active',
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('syncInvoiceToSquare trigger', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.invoiceFindById.mockResolvedValue({ id: 'inv-1', status: 'sent' });
    mocks.cancelInvoice.mockResolvedValue('closed');
  });

  describe('draft → sent', () => {
    beforeEach(() => {
      mocks.studentFindById.mockResolvedValue(sampleStudent);
      mocks.sendInvoice.mockResolvedValue({
        squareCustomerId: 'SQ-CUST',
        squareOrderId: 'SQ-ORDER',
        squareInvoiceId: 'SQ-INV',
      });
    });

    it('sends the invoice via Square and stamps ids', async () => {
      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, { ...baseSent, status: 'draft' }),
          after: makeSnap(true, baseSent),
        },
      });

      expect(mocks.sendInvoice).toHaveBeenCalledTimes(1);
      const arg = mocks.sendInvoice.mock.calls[0][0];
      expect(arg.idempotencyKey).toBe('inv-1');
      expect(arg.locationId).toBe('LW0MMBZ');
      expect(arg.customer.email).toBe('rita@example.com');
      expect(arg.customer.name).toBe('Rita Thompson');
      expect(arg.lineItems[0].unitAmountCents).toBe(3250);

      expect(mocks.markSquareSynced).toHaveBeenCalledWith({
        id: 'inv-1',
        squareOrderId: 'SQ-ORDER',
        squareInvoiceId: 'SQ-INV',
      });
      expect(mocks.recordSquareSyncError).not.toHaveBeenCalled();
    });

    it('skips when invoice already has a squareInvoiceId (idempotent)', async () => {
      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, { ...baseSent, status: 'draft' }),
          after: makeSnap(true, {
            ...baseSent,
            squareInvoiceId: 'SQ-INV-PRIOR',
          }),
        },
      });

      expect(mocks.sendInvoice).not.toHaveBeenCalled();
      expect(mocks.markSquareSynced).not.toHaveBeenCalled();
    });

    it('skips when invoice has a prior sync error (waits for admin retry)', async () => {
      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, { ...baseSent, status: 'draft' }),
          after: makeSnap(true, {
            ...baseSent,
            squareSyncError: 'Previous error',
          }),
        },
      });

      expect(mocks.sendInvoice).not.toHaveBeenCalled();
    });

    it('records sync error when student not found', async () => {
      mocks.studentFindById.mockResolvedValue(undefined);

      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, { ...baseSent, status: 'draft' }),
          after: makeSnap(true, baseSent),
        },
      });

      expect(mocks.sendInvoice).not.toHaveBeenCalled();
      expect(mocks.recordSquareSyncError).toHaveBeenCalledWith({
        id: 'inv-1',
        error: expect.stringMatching(/Student not found/),
      });
    });

    it('records sync error when student is Hope Scholarship (defense-in-depth)', async () => {
      mocks.studentFindById.mockResolvedValue({
        ...sampleStudent,
        isHopeScholarship: true,
      });

      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, { ...baseSent, status: 'draft' }),
          after: makeSnap(true, baseSent),
        },
      });

      expect(mocks.sendInvoice).not.toHaveBeenCalled();
      expect(mocks.recordSquareSyncError).toHaveBeenCalledWith({
        id: 'inv-1',
        error: expect.stringMatching(/Hope Scholarship/),
      });
    });

    it('records sync error when Square API throws', async () => {
      mocks.sendInvoice.mockRejectedValue(new Error('Square was down'));

      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, { ...baseSent, status: 'draft' }),
          after: makeSnap(true, baseSent),
        },
      });

      expect(mocks.markSquareSynced).not.toHaveBeenCalled();
      expect(mocks.recordSquareSyncError).toHaveBeenCalledWith({
        id: 'inv-1',
        error: 'Square was down',
      });
    });

    it('records a generic error when Square throws a non-Error', async () => {
      mocks.sendInvoice.mockRejectedValue('something weird');

      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, { ...baseSent, status: 'draft' }),
          after: makeSnap(true, baseSent),
        },
      });

      expect(mocks.recordSquareSyncError).toHaveBeenCalledWith({
        id: 'inv-1',
        error: expect.stringMatching(/Unknown Square sync error/i),
      });
    });
  });

  describe('sent → void', () => {
    it('cancels on Square when the invoice has a squareInvoiceId', async () => {

      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, {
            ...baseSent,
            squareInvoiceId: 'SQ-INV-1',
          }),
          after: makeSnap(true, {
            ...baseSent,
            status: 'void',
            squareInvoiceId: 'SQ-INV-1',
            squareSyncError: 'Square was down',
          }),
        },
      });

      expect(mocks.cancelInvoice).toHaveBeenCalledWith('SQ-INV-1');
      // Clear prior sync error after a successful cancel
      expect(mocks.recordSquareSyncError).toHaveBeenCalledWith({
        id: 'inv-1',
        error: '',
      });
    });

    it('skips cancel when no squareInvoiceId on the invoice', async () => {
      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, { ...baseSent }),
          after: makeSnap(true, { ...baseSent, status: 'void' }),
        },
      });

      expect(mocks.cancelInvoice).not.toHaveBeenCalled();
    });

    it('records sync error when Square cancel throws', async () => {
      mocks.cancelInvoice.mockRejectedValue(new Error('INVALID_INVOICE_STATUS'));

      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, {
            ...baseSent,
            squareInvoiceId: 'SQ-INV-1',
          }),
          after: makeSnap(true, {
            ...baseSent,
            status: 'void',
            squareInvoiceId: 'SQ-INV-1',
          }),
        },
      });

      expect(mocks.recordSquareSyncError).toHaveBeenCalledWith({
        id: 'inv-1',
        error: 'INVALID_INVOICE_STATUS',
      });
    });
  });

  describe('Firestore Timestamp / string coercion', () => {
    it('coerces Timestamp-ish objects (with .toDate) to Date', async () => {
      mocks.studentFindById.mockResolvedValue(sampleStudent);
      mocks.sendInvoice.mockResolvedValue({
        squareCustomerId: 'SQ-CUST',
        squareOrderId: 'SQ-ORDER',
        squareInvoiceId: 'SQ-INV',
      });

      const timestampLike = {
        toDate: () => new Date('2026-04-20T10:00:00Z'),
      };

      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, { ...baseSent, status: 'draft' }),
          after: makeSnap(true, {
            ...baseSent,
            createdAt: timestampLike,
            updatedAt: timestampLike,
            issuedAt: timestampLike,
          }),
        },
      });

      expect(mocks.sendInvoice).toHaveBeenCalledTimes(1);
    });

    it('coerces ISO date strings to Date', async () => {
      mocks.studentFindById.mockResolvedValue(sampleStudent);
      mocks.sendInvoice.mockResolvedValue({
        squareCustomerId: 'SQ-CUST',
        squareOrderId: 'SQ-ORDER',
        squareInvoiceId: 'SQ-INV',
      });

      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, { ...baseSent, status: 'draft' }),
          after: makeSnap(true, {
            ...baseSent,
            createdAt: '2026-04-20T10:00:00Z',
            updatedAt: '2026-04-20T10:00:00Z',
            issuedAt: '2026-04-20T10:00:00Z',
          }),
        },
      });

      expect(mocks.sendInvoice).toHaveBeenCalledTimes(1);
    });

    it('handles an invalid date string gracefully (returns undefined)', async () => {
      mocks.studentFindById.mockResolvedValue(sampleStudent);
      mocks.sendInvoice.mockResolvedValue({
        squareCustomerId: 'SQ-CUST',
        squareOrderId: 'SQ-ORDER',
        squareInvoiceId: 'SQ-INV',
      });

      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, { ...baseSent, status: 'draft' }),
          after: makeSnap(true, {
            ...baseSent,
            createdAt: 'not-a-real-date',
          }),
        },
      });

      expect(mocks.sendInvoice).toHaveBeenCalledTimes(1);
    });

    it('extracts paymentRecord when present on the Firestore doc', async () => {
      // Paid status with partially-shaped paymentRecord — the extractor
      // reads paymentRecord and coerces its recordedAt to Date.
      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, baseSent),
          after: makeSnap(true, {
            ...baseSent,
            status: 'paid',
            paymentRecord: {
              source: 'square-webhook',
              squarePaymentId: 'SQ-PAY-1',
              // recordedAt absent — extractor falls back to new Date()
            },
            squareInvoiceId: 'SQ-INV-1',
          }),
        },
      });

      expect(mocks.sendInvoice).not.toHaveBeenCalled();
      expect(mocks.cancelInvoice).not.toHaveBeenCalled();
    });
  });

  describe('no-op paths', () => {
    it('skips when the doc is deleted (no after snapshot)', async () => {
      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(true, baseSent),
          after: makeSnap(false),
        },
      });

      expect(mocks.sendInvoice).not.toHaveBeenCalled();
      expect(mocks.cancelInvoice).not.toHaveBeenCalled();
      expect(mocks.markSquareSynced).not.toHaveBeenCalled();
    });

    it('skips when status is draft (not yet sent)', async () => {
      await handler({
        params: { invoiceId: 'inv-1' },
        data: {
          before: makeSnap(false),
          after: makeSnap(true, { ...baseSent, status: 'draft' }),
        },
      });

      expect(mocks.sendInvoice).not.toHaveBeenCalled();
      expect(mocks.cancelInvoice).not.toHaveBeenCalled();
    });

  });

  describe('settled outside the Square invoice (#104)', () => {
    const open = { ...baseSent, squareInvoiceId: 'SQ-INV-1' };
    const paidVia = (source?: string) => ({
      ...open,
      status: 'paid',
      ...(source && {
        paymentRecord: { source, recordedAt: new Date('2026-04-21T10:00:00Z') },
      }),
    });
    const run = (
      before: Record<string, unknown> | undefined,
      after: Record<string, unknown>
    ) =>
      handler({
        params: { invoiceId: 'inv-1' },
        data: { before: makeSnap(!!before, before), after: makeSnap(true, after) },
      });

    it.each([
      'admin-manual',
      'venmo-manual',
      'venmo-import',
      'square-pos',
      'square-manual',
    ])('cancels when paid via %s, and again if voided after', async (source) => {
      await run(open, paidVia(source));
      expect(mocks.cancelInvoice).toHaveBeenCalledWith('SQ-INV-1');

      await run(paidVia(source), { ...paidVia(source), status: 'void' });
      expect(mocks.cancelInvoice).toHaveBeenCalledTimes(2);
      // Nothing to write back, so nothing fires the trigger again.
      expect(mocks.recordSquareSyncError).not.toHaveBeenCalled();
    });

    it('leaves it alone when the family paid the Square invoice', async () => {
      const paid = paidVia('square-webhook');
      await run(open, paid);
      await run(paid, { ...paid, status: 'void' });
      expect(mocks.cancelInvoice).not.toHaveBeenCalled();
    });

    it('does nothing on later writes to a settled invoice', async () => {
      const paid = paidVia('venmo-manual');
      await run(paid, { ...paid, squareSyncError: 'Square was down' });
      await run(paid, paidVia('venmo-import'));
      expect(mocks.cancelInvoice).not.toHaveBeenCalled();
    });

    it.each(['paid', 'void'])(
      'cancels when the Square id lands after it was already %s',
      async (status) => {
        const settled = { ...paidVia('venmo-manual'), status };
        await run({ ...settled, squareInvoiceId: undefined }, settled);
        expect(mocks.cancelInvoice).toHaveBeenCalledWith('SQ-INV-1');
      }
    );

    it('does nothing for an invoice never sent to Square', async () => {
      await run(undefined, {
        ...paidVia('venmo-manual'),
        squareInvoiceId: undefined,
      });
      expect(mocks.cancelInvoice).not.toHaveBeenCalled();
    });

    it.each([
      [undefined],
      [{ id: 'inv-1', status: 'paid' }],
      [{ id: 'inv-1', status: 'sent', squareInvoiceId: 'SQ-INV-1' }],
    ])('does not publish when the invoice has moved on: %j', async (current) => {
      mocks.invoiceFindById.mockResolvedValue(current);
      await run({ ...baseSent, status: 'draft' }, baseSent);
      expect(mocks.sendInvoice).not.toHaveBeenCalled();
      expect(mocks.recordSquareSyncError).not.toHaveBeenCalled();
    });

    it.each([
      ['paid', /paid twice/],
      ['part-paid', /took part of the payment/],
    ])('tells Katie when Square says %s', async (outcome, message) => {
      mocks.cancelInvoice.mockResolvedValue(outcome);
      await run(open, paidVia('venmo-manual'));
      expect(mocks.recordSquareSyncError).toHaveBeenCalledWith({
        id: 'inv-1',
        error: expect.stringMatching(message),
      });
      expect(reportSyncFailureMock).toHaveBeenCalledTimes(1);

      // A redelivery, with the error already on the invoice, writes nothing.
      const { error } = mocks.recordSquareSyncError.mock.calls[0][0];
      await run(open, { ...paidVia('venmo-manual'), squareSyncError: error });
      expect(mocks.recordSquareSyncError).toHaveBeenCalledTimes(1);
      expect(reportSyncFailureMock).toHaveBeenCalledTimes(1);
    });

    it('tells Katie when the family paid before it was voided', async () => {
      mocks.cancelInvoice.mockResolvedValue('paid');
      await run(open, { ...open, status: 'void' });
      expect(mocks.recordSquareSyncError).toHaveBeenCalledWith({
        id: 'inv-1',
        error: expect.stringMatching(/voided here/),
      });
    });

    it('takes Square paid as the explanation when there is no payment record', async () => {
      mocks.cancelInvoice.mockResolvedValue('paid');
      await run(open, paidVia());
      await run(paidVia(), { ...open, status: 'void' });
      expect(mocks.recordSquareSyncError).not.toHaveBeenCalled();
    });

    it('records the error when Square cannot be reached', async () => {
      mocks.cancelInvoice.mockRejectedValue(new Error('Square was down'));
      await run(open, paidVia('admin-manual'));
      expect(mocks.recordSquareSyncError).toHaveBeenCalledWith({
        id: 'inv-1',
        error: 'Square was down',
      });
    });
  });

  // Race: doc deleted between trigger fire and Square-call completion. The
  // trigger has positive context that the doc existed (it just fired on a
  // change to it), so a NOT_FOUND on the writeback is benign. Anything
  // else from the writeback is a real failure and must propagate.
  describe('writeback NOT_FOUND tolerance (mid-sync delete)', () => {
    const grpcNotFound = (): Error =>
      Object.assign(new Error('5 NOT_FOUND: no entity to update'), { code: 5 });

    beforeEach(() => {
      mocks.studentFindById.mockResolvedValue(sampleStudent);
      mocks.sendInvoice.mockResolvedValue({
        squareCustomerId: 'SQ-CUST',
        squareOrderId: 'SQ-ORDER',
        squareInvoiceId: 'SQ-INV',
      });
    });

    it('returns cleanly when send-success writeback hits NOT_FOUND', async () => {
      mocks.markSquareSynced.mockRejectedValueOnce(grpcNotFound());

      await expect(
        handler({
          params: { invoiceId: 'inv-1' },
          data: {
            before: makeSnap(true, { ...baseSent, status: 'draft' }),
            after: makeSnap(true, baseSent),
          },
        })
      ).resolves.toBeUndefined();
    });

    it('recognises NOT_FOUND over REST, which dev and prod use', async () => {
      mocks.markSquareSynced.mockRejectedValueOnce(
        Object.assign(new Error('No document to update'), { code: 404 })
      );

      await expect(
        handler({
          params: { invoiceId: 'inv-1' },
          data: {
            before: makeSnap(true, { ...baseSent, status: 'draft' }),
            after: makeSnap(true, baseSent),
          },
        })
      ).resolves.toBeUndefined();
      expect(mocks.recordSquareSyncError).not.toHaveBeenCalled();
    });

    it('returns cleanly when send-error writeback hits NOT_FOUND', async () => {
      mocks.sendInvoice.mockRejectedValueOnce(new Error('Square 500'));
      mocks.recordSquareSyncError.mockRejectedValueOnce(grpcNotFound());

      await expect(
        handler({
          params: { invoiceId: 'inv-1' },
          data: {
            before: makeSnap(true, { ...baseSent, status: 'draft' }),
            after: makeSnap(true, baseSent),
          },
        })
      ).resolves.toBeUndefined();
    });

    it('returns cleanly when cancel-success writeback hits NOT_FOUND', async () => {
      mocks.recordSquareSyncError.mockRejectedValueOnce(grpcNotFound());

      await expect(
        handler({
          params: { invoiceId: 'inv-1' },
          data: {
            before: makeSnap(true, {
              ...baseSent,
              squareInvoiceId: 'SQ-INV-1',
            }),
            after: makeSnap(true, {
              ...baseSent,
              status: 'void',
              squareInvoiceId: 'SQ-INV-1',
              squareSyncError: 'Square was down',
            }),
          },
        })
      ).resolves.toBeUndefined();
    });

    it('propagates non-NOT_FOUND errors from the error-writeback', async () => {
      // Square call fails → outer catch records a sync error → that
      // recordSquareSyncError write hits PERMISSION_DENIED. NOT_FOUND
      // would be benign; PERMISSION_DENIED is a real config bug we want
      // surfaced (Firestore will retry the trigger).
      mocks.sendInvoice.mockRejectedValueOnce(new Error('Square 500'));
      const permissionDenied = Object.assign(
        new Error('7 PERMISSION_DENIED: caller missing iam.firestore.update'),
        { code: 7 }
      );
      mocks.recordSquareSyncError.mockRejectedValueOnce(permissionDenied);

      await expect(
        handler({
          params: { invoiceId: 'inv-1' },
          data: {
            before: makeSnap(true, { ...baseSent, status: 'draft' }),
            after: makeSnap(true, baseSent),
          },
        })
      ).rejects.toThrow('PERMISSION_DENIED');
    });
  });
});

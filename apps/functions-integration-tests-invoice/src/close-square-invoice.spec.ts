/**
 * An invoice settled outside Square must stop being payable in Square (#104).
 *
 * Runs the real chain: portal callable → `syncInvoiceToSquare` trigger → the
 * Square mock, which keeps each invoice's status and version as Square does.
 * All people are invented.
 */
import { createHmac } from 'crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  ADMIN_USER,
  EMULATOR_CONFIG,
  TRIGGER_WAIT_TIMEOUT_MS,
  callFunction,
  clearAuthEmulator,
  clearFirestoreEmulator,
  createTestUser,
  getFirestoreDoc,
  setFirestoreDoc,
} from '@maple/firebase/integration-test-utils';
import type {
  CreateInvoiceResponse,
  CreateStudentResponse,
} from '@maple/ts/firebase/api-types';

const mockUrl = EMULATOR_CONFIG.squareMockServerUrl;
const SIGNED_URL = `https://us-east4-${EMULATOR_CONFIG.projectId}.cloudfunctions.net/squareWebhook`;
const WEBHOOK_URL = `${EMULATOR_CONFIG.functionsHost}/${EMULATOR_CONFIG.projectId}/${EMULATOR_CONFIG.region}/squareWebhook`;

// Must match SQUARE_WEBHOOK_SIGNATURE_KEY in tools/run-integration-tests.sh.
const SIGNATURE_KEY = 'mock-key';

function signWebhook(body: unknown, secret: string): string {
  return createHmac('sha256', secret)
    .update(SIGNED_URL + JSON.stringify(body))
    .digest('base64');
}

type Doc = Record<string, unknown>;

async function until<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean
): Promise<T> {
  const deadline = Date.now() + TRIGGER_WAIT_TIMEOUT_MS;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    value = await read();
  }
  return value;
}

const invoiceDoc = async (id: string): Promise<Doc> =>
  (await getFirestoreDoc('invoices', id)) as Doc;

async function squareStatus(squareInvoiceId: string): Promise<string> {
  const res = await fetch(`${mockUrl}/v2/invoices/${squareInvoiceId}`);
  return ((await res.json()) as { invoice: { status: string } }).invoice.status;
}

async function squareCalls(squareInvoiceId: string, verb: string) {
  const res = await fetch(`${mockUrl}/_mock/requests`);
  const { requests } = (await res.json()) as {
    requests: Array<{ path: string }>;
  };
  return requests.filter(
    (r) => r.path === `/v2/invoices/${squareInvoiceId}/${verb}`
  ).length;
}

/** What Square posts about an invoice; `invoice.canceled` follows our cancel. */
async function postSquareEvent(type: string, squareInvoiceId: string) {
  const body = {
    merchant_id: 'ML-TEST',
    type,
    event_id: `evt-${type}-${squareInvoiceId}`,
    created_at: '2026-12-01T15:00:00Z',
    data: {
      type: 'invoice',
      id: squareInvoiceId,
      object: {
        invoice: {
          id: squareInvoiceId,
          payment_requests: [{ completed_payment_ids: ['SQ-PAY-SECOND'] }],
        },
      },
    },
  };
  const res = await fetch(WEBHOOK_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-square-hmacsha256-signature': signWebhook(body, SIGNATURE_KEY),
    },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
}

describe('Closing the Square invoice', () => {
  let idToken: string;
  let studentId: string;

  const call = async <T>(functionName: string, data: unknown): Promise<T> => {
    const result = await callFunction<unknown, T>({ functionName, data, idToken });
    expect(result.status).toBe(200);
    return result.data as T;
  };

  /** Sent, and published in Square. */
  async function openInvoice(): Promise<{ id: string; squareId: string }> {
    const { invoice } = await call<CreateInvoiceResponse>(
      'invoices/createInvoice',
      {
        studentId,
        status: 'sent',
        lineItems: [
          {
            id: 'line-1',
            description: 'Lesson',
            quantity: 1,
            unitAmountCents: 5400,
            subtotalCents: 5400,
          },
        ],
      }
    );
    const doc = await until(
      () => invoiceDoc(invoice.id),
      (d) => Boolean(d['squareInvoiceId'])
    );
    const squareId = doc['squareInvoiceId'] as string;
    expect(await squareStatus(squareId)).toBe('UNPAID');
    return { id: invoice.id, squareId };
  }

  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
    const admin = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    idToken = admin.idToken;
    await setFirestoreDoc('admins', admin.uid, {
      userId: admin.uid,
      email: admin.email,
    });
    const created = await call<CreateStudentResponse>('people/createStudent', {
      name: 'Test Student',
      instrument: 'violin',
      isAdultStudent: false,
      primaryTeacherId: 'instructor-test',
      isHopeScholarship: false,
      primaryContactName: 'Robin Ashfield',
      primaryContactEmail: 'robin@example.com',
      status: 'active',
    });
    studentId = created.student.id;
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  it('cancels on a Venmo payment, once, and stays paid through the void', async () => {
    const { id, squareId } = await openInvoice();
    await call('invoices/recordInvoicePayment', { id, source: 'venmo-manual' });
    expect(
      await until(() => squareStatus(squareId), (s) => s === 'CANCELED')
    ).toBe('CANCELED');

    // Square then tells us about the cancel. The invoice is still paid.
    await postSquareEvent('invoice.canceled', squareId);
    const paid = await invoiceDoc(id);
    expect(paid['status']).toBe('paid');
    expect((paid['paymentRecord'] as Doc)['source']).toBe('venmo-manual');
    expect(paid['squareSyncError']).toBeFalsy();

    // Voiding it finds the invoice closed: no second cancel, and no error.
    await call('invoices/updateInvoice', { id, status: 'void' });
    await new Promise((resolve) => setTimeout(resolve, 3000));
    expect(await squareCalls(squareId, 'cancel')).toBe(1);
    expect((await invoiceDoc(id))['squareSyncError']).toBeFalsy();
  }, 60000);

  it('cancels one paid while it was still being published', async () => {
    const { squareId } = await openInvoice();
    // The state the race leaves: paid first, then the Square id is stamped.
    const paid = {
      studentId,
      status: 'paid',
      lineItems: [],
      totalCents: 5400,
      paymentRecord: { source: 'admin-manual', recordedAt: new Date() },
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await setFirestoreDoc('invoices', 'inv-in-flight', paid);
    await setFirestoreDoc('invoices', 'inv-in-flight', {
      ...paid,
      squareInvoiceId: squareId,
    });
    expect(
      await until(() => squareStatus(squareId), (s) => s === 'CANCELED')
    ).toBe('CANCELED');
  }, 60000);

  it('flags the invoice when the family had already paid Square', async () => {
    const { id, squareId } = await openInvoice();
    await fetch(`${mockUrl}/_mock/invoices/${squareId}/pay`, { method: 'POST' });
    await call('invoices/recordInvoicePayment', { id, source: 'venmo-manual' });

    const flagged = await until(
      () => invoiceDoc(id),
      (d) => Boolean(d['squareSyncError'])
    );
    expect(flagged['squareSyncError']).toMatch(/paid twice/);

    // The late webhook must not replace the Venmo record.
    await postSquareEvent('invoice.payment_made', squareId);
    const after = await invoiceDoc(id);
    expect((after['paymentRecord'] as Doc)['source']).toBe('venmo-manual');
    expect(after['squareSyncError']).toBe(flagged['squareSyncError']);

    const attention = await call<{
      groups: Array<{ kind: string; rows: Array<{ id: string }> }>;
    }>('getNeedsAttention', {});
    const rows =
      attention.groups.find((g) => g.kind === 'invoice-sync-failed')?.rows ?? [];
    expect(rows.map((r) => r.id)).toContain(id);
  }, 60000);

  it('leaves an invoice paid through Square alone', async () => {
    const { id, squareId } = await openInvoice();
    await fetch(`${mockUrl}/_mock/invoices/${squareId}/pay`, { method: 'POST' });
    await postSquareEvent('invoice.payment_made', squareId);
    await new Promise((resolve) => setTimeout(resolve, 3000));

    const doc = await invoiceDoc(id);
    expect(doc['status']).toBe('paid');
    expect((doc['paymentRecord'] as Doc)['source']).toBe('square-webhook');
    expect(doc['squareSyncError']).toBeFalsy();
    expect(await squareCalls(squareId, 'cancel')).toBe(0);
  }, 60000);
});

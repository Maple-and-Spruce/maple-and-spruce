/**
 * A customer cancelling their own class registration (#130), end to end:
 * `registrationPayments/cancelOwnRegistration` against the emulators and the
 * Square mock, whose refunds honour idempotency keys as Square's do.
 *
 * The contract a customer and Katie rely on:
 * - before the free cancellation date it is cancelled, the money goes back to
 *   where it came from, the seat reopens, and both are emailed;
 * - however often it is sent, Square refunds once;
 * - after the date, or with the wrong email, nothing happens and the answer is
 *   the same;
 * - anything it cannot refund cleanly goes to Katie, and is never called
 *   refunded.
 *
 * All people are invented.
 */
import { createHmac } from 'crypto';
import {
  ADMIN_USER,
  EMULATOR_CONFIG,
  PUBLISHED_CLASS,
  TRIGGER_WAIT_TIMEOUT_MS,
  callFunction,
  clearAuthEmulator,
  clearFirestoreEmulator,
  createTestUser,
  getFirestoreDoc,
  listFirestoreDocs,
  setFirestoreDoc,
  type TestUser,
} from '@maple/firebase/integration-test-utils';
import type { RegistrationActivity } from '@maple/ts/domain';
import type {
  CancelOwnRegistrationRequest,
  CancelOwnRegistrationResponse,
  CancelRegistrationRequest,
  CancelRegistrationResponse,
  CreateRegistrationRequest,
  CreateRegistrationResponse,
  GetRegistrationRequest,
  GetRegistrationResponse,
  LookupRegistrationForCancellationRequest,
  LookupRegistrationForCancellationResponse,
} from '@maple/ts/firebase/api-types';

const SQUARE_MOCK = EMULATOR_CONFIG.squareMockServerUrl;
// Must match SQUARE_WEBHOOK_SIGNATURE_KEY in tools/run-integration-tests.sh.
const SIGNATURE_KEY = 'mock-key';
const FAR_CLASS = 'own-cancel-far';
const SOON_CLASS = 'own-cancel-soon';

function classInDays(days: number, overrides: Record<string, unknown> = {}) {
  const at = new Date(Date.now() + days * 86_400_000).toISOString();
  return {
    ...PUBLISHED_CLASS,
    sessions: [{ dateTime: at }],
    firstSessionAt: at,
    ...overrides,
  };
}

const numberFor = (id: string) => `MS-${id.toUpperCase()}`;
const emailFor = (id: string) => `${id}@example.com`;

/** A confirmed $47.70 web registration. `id` is six characters. */
function seedReg(id: string, overrides: Record<string, unknown> = {}) {
  return setFirestoreDoc('registrations', id, {
    classId: FAR_CLASS,
    customerEmail: emailFor(id),
    customerName: 'Robin Ashfield',
    quantity: 1,
    pricePaidCents: 4770,
    subtotalCents: 4500,
    taxAmountCents: 270,
    taxRatePercent: 6,
    squarePaymentId: `pay-${id}`,
    confirmationNumber: numberFor(id),
    status: 'confirmed',
    source: 'web',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  });
}

const cancelOwn = (id: string, overrides: Partial<CancelOwnRegistrationRequest> = {}) =>
  callFunction<CancelOwnRegistrationRequest, CancelOwnRegistrationResponse>({
    functionName: 'registrationPayments/cancelOwnRegistration',
    data: { confirmationNumber: numberFor(id), email: emailFor(id), ...overrides },
  });

const lookup = (id: string) =>
  callFunction<
    LookupRegistrationForCancellationRequest,
    LookupRegistrationForCancellationResponse
  >({
    functionName: 'publicSite/lookupRegistrationForCancellation',
    data: { confirmationNumber: numberFor(id), email: emailFor(id) },
  });

function errorMessage(raw: unknown): string | undefined {
  return (raw as { error?: { message?: string } })?.error?.message;
}

async function mockPost(path: string, body: unknown = {}): Promise<void> {
  const res = await fetch(`${SQUARE_MOCK}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
}

interface RefundRequest {
  payment_id: string;
  idempotency_key: string;
  amount_money: { amount: number };
}

async function refundRequests(): Promise<RefundRequest[]> {
  const body = (await (await fetch(`${SQUARE_MOCK}/_mock/requests`)).json()) as {
    requests: Array<{ method: string; path: string; body: RefundRequest }>;
  };
  return body.requests
    .filter((r) => r.method === 'POST' && r.path.startsWith('/v2/refunds'))
    .map((r) => r.body);
}

function sign(text: string, secret: string): string {
  return createHmac('sha256', secret).update(text).digest('base64');
}

/** Square's own `refund.updated` for a refund the app made, signed. */
async function squareReportsRefund(
  refundId: string,
  paymentId: string,
  amountCents: number
): Promise<number> {
  const { functionsHost, projectId, region } = EMULATOR_CONFIG;
  const body = JSON.stringify({
    merchant_id: 'ML-TEST',
    type: 'refund.updated',
    event_id: `evt-${refundId}`,
    created_at: new Date().toISOString(),
    data: {
      type: 'refund',
      id: refundId,
      object: {
        refund: {
          id: refundId,
          payment_id: paymentId,
          amount_money: { amount: amountCents, currency: 'USD' },
          status: 'COMPLETED',
        },
      },
    },
  });
  const signedUrl = `https://us-east4-${projectId}.cloudfunctions.net/squareWebhook`;
  const response = await fetch(`${functionsHost}/${projectId}/${region}/squareWebhook`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-square-hmacsha256-signature': sign(signedUrl + body, SIGNATURE_KEY),
    },
    body,
  });
  return response.status;
}

interface Mail {
  to?: string;
  template?: { name?: string; data?: Record<string, unknown> };
}

async function mail(): Promise<Mail[]> {
  return (await listFirestoreDocs('mail')).map((d) => d.data as Mail);
}

const named = (all: Mail[], name: string) =>
  all.filter((m) => m.template?.name === name);

async function pollUntil<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean
): Promise<T> {
  const deadline = Date.now() + TRIGGER_WAIT_TIMEOUT_MS;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    value = await read();
  }
  return value;
}

describe('cancelOwnRegistration', () => {
  let adminUser: TestUser;

  beforeAll(async () => {
    await clearAuthEmulator();
    adminUser = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
  });

  beforeEach(async () => {
    await clearFirestoreEmulator();
    await mockPost('/_mock/reset');
    await setFirestoreDoc('admins', adminUser.uid, {
      userId: adminUser.uid,
      email: adminUser.email,
    });
    await setFirestoreDoc('classes', FAR_CLASS, classInDays(30));
    await setFirestoreDoc('classes', SOON_CLASS, classInDays(5));
  });

  afterAll(async () => {
    // Let the class sync triggers finish: the next file shares this Square
    // mock, and some of them assert that it was not called at all.
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await clearAuthEmulator();
    await clearFirestoreEmulator();
    await mockPost('/_mock/reset');
  });

  async function historyOf(id: string): Promise<RegistrationActivity[]> {
    const result = await callFunction<GetRegistrationRequest, GetRegistrationResponse>({
      functionName: 'registrations/getRegistration',
      data: { id },
      idToken: adminUser.idToken,
    });
    expect(result.status).toBe(200);
    return result.data?.activity ?? [];
  }

  const adminCancel = (data: CancelRegistrationRequest) =>
    callFunction<CancelRegistrationRequest, CancelRegistrationResponse>({
      functionName: 'registrationPayments/cancelRegistration',
      data,
      idToken: adminUser.idToken,
    });

  async function expectHandedToKatie(id: string): Promise<void> {
    const stored = await getFirestoreDoc('registrations', id);
    expect(stored).toMatchObject({ status: 'confirmed' });
    expect(stored?.['cancellationRequestedAt']).toBeDefined();
    const sent = await mail();
    expect(named(sent, 'registration-cancellation-request-staff')).toHaveLength(1);
    expect(named(sent, 'registration-cancellation-requested')).toHaveLength(1);
    expect(named(sent, 'registration-cancelled')).toHaveLength(0);
  }

  it('refunds in full, records it as the customer with their reason, emails only them, and reopens the seat', async () => {
    await seedReg('full01');
    await setFirestoreDoc(`classes/${FAR_CLASS}/waitlist`, 'wait-1', {
      email: 'waiting@example.com',
      createdAt: new Date().toISOString(),
    });

    expect((await lookup('full01')).data).toMatchObject({
      found: true,
      status: 'confirmed',
      amountPaidCents: 4770,
      cancelledBy: 'online',
    });

    const result = await cancelOwn('full01', { reason: 'schedule-conflict' });
    expect(result.status).toBe(200);
    expect(result.data).toEqual({ outcome: 'cancelled', refundedCents: 4770 });

    const refunds = await refundRequests();
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({
      payment_id: 'pay-full01',
      amount_money: { amount: 4770 },
    });

    const stored = await getFirestoreDoc('registrations', 'full01');
    expect(stored).toMatchObject({
      status: 'refunded',
      refundedAmountCents: 4770,
      squareRefundIds: [stored?.['squareRefundId']],
    });
    expect(stored?.['refundedAt']).toBeDefined();
    expect(stored?.['cancellationRequestedAt']).toBeUndefined();

    const history = await historyOf('full01');
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      type: 'refunded',
      byCustomer: true,
      amountCents: 4770,
      fromStatus: 'confirmed',
      toStatus: 'refunded',
    });

    const sent = await mail();
    expect(named(sent, 'registration-cancelled')).toMatchObject([
      { to: emailFor('full01'), template: { data: { refundAmount: '$47.70' } } },
    ]);
    // Katie does not want an email about a refund that is already done.
    expect(sent.filter((m) => m.template?.name?.endsWith('-staff'))).toEqual([]);
    expect(await getFirestoreDoc('registrations', 'full01')).toMatchObject({
      cancellationReason: 'schedule-conflict',
    });
    expect(named(sent, 'registration-cancellation-request-staff')).toHaveLength(0);

    // Square's webhook for the same refund changes nothing.
    expect(
      await squareReportsRefund(stored?.['squareRefundId'] as string, 'pay-full01', 4770)
    ).toBe(200);
    expect(await getFirestoreDoc('registrations', 'full01')).toMatchObject({
      status: 'refunded',
      refundedAmountCents: 4770,
    });
    expect(await historyOf('full01')).toHaveLength(1);

    // The page now says where it stands.
    expect((await lookup('full01')).data).toMatchObject({
      status: 'refunded',
      refundedCents: 4770,
    });

    // Same as a staff cancellation: the open spot reaches the waitlist.
    const spotMail = await pollUntil(
      async () => named(await mail(), 'class-spot-available'),
      (m) => m.length > 0
    );
    expect(spotMail).toMatchObject([{ to: 'waiting@example.com' }]);
  });

  it('gives a card and gift card split back to each', async () => {
    await mockPost('/_mock/gift-cards', {
      cards: [
        { nonce: 'gftok:own', id: 'gc-own', gan: '7783320000004821', balanceCents: 2000 },
      ],
    });
    const created = await callFunction<CreateRegistrationRequest, CreateRegistrationResponse>({
      functionName: 'createRegistration',
      data: {
        classId: FAR_CLASS,
        customerEmail: 'split@example.com',
        customerName: 'Robin Ashfield',
        quantity: 1,
        giftCardNonce: 'gftok:own',
        paymentNonce: 'cnon:card-nonce-ok',
      },
    });
    expect(created.status).toBe(200);
    const registration = created.data!.registration;
    expect(registration.giftCardPaidCents).toBe(2000);

    const result = await cancelOwn('', {
      confirmationNumber: registration.confirmationNumber!,
      email: 'split@example.com',
    });
    expect(result.data).toEqual({
      outcome: 'cancelled',
      refundedCents: registration.pricePaidCents,
    });

    expect(
      (await refundRequests()).map((r) => [r.payment_id, r.amount_money.amount])
    ).toEqual([
      [registration.squarePaymentId, registration.pricePaidCents - 2000],
      [registration.squareGiftCardPaymentId, 2000],
    ]);
    const card = (await (
      await fetch(`${SQUARE_MOCK}/_mock/gift-cards/gc-own`)
    ).json()) as { card: { balanceCents: number } };
    expect(card.card.balanceCents).toBe(2000);
    expect(await getFirestoreDoc('registrations', registration.id)).toMatchObject({
      status: 'refunded',
      refundedAmountCents: registration.pricePaidCents,
    });
  });

  it('refunds once for two tabs at once and a third try after', async () => {
    await seedReg('twice1');
    const both = await Promise.all([cancelOwn('twice1'), cancelOwn('twice1')]);
    for (const answer of both) {
      expect(answer.status).toBe(200);
      expect(['cancelled', 'in-progress']).toContain(answer.data?.outcome);
    }
    expect(both.some((a) => a.data?.outcome === 'cancelled')).toBe(true);

    expect((await cancelOwn('twice1')).data).toEqual({
      outcome: 'cancelled',
      refundedCents: 4770,
    });
    expect(await refundRequests()).toHaveLength(1);
    expect(await getFirestoreDoc('registrations', 'twice1')).toMatchObject({
      refundedAmountCents: 4770,
    });
    expect(named(await mail(), 'registration-cancelled')).toHaveLength(1);
    expect(await historyOf('twice1')).toHaveLength(1);
  });

  it('refunds once when staff cancel at the same moment', async () => {
    await seedReg('staff1');
    await Promise.all([
      cancelOwn('staff1'),
      adminCancel({ id: 'staff1', refund: true }),
    ]);
    expect(await refundRequests()).toHaveLength(1);
    expect(await getFirestoreDoc('registrations', 'staff1')).toMatchObject({
      status: 'refunded',
      refundedAmountCents: 4770,
    });
  });

  it('picks up a refund Square made when the save was lost', async () => {
    await seedReg('lost01');
    expect((await cancelOwn('lost01')).data?.outcome).toBe('cancelled');
    const refunded = await getFirestoreDoc('registrations', 'lost01');
    // As a crash between Square's answer and the save leaves it.
    await seedReg('lost01');

    expect((await cancelOwn('lost01')).data).toEqual({
      outcome: 'cancelled',
      refundedCents: 4770,
    });
    const keys = (await refundRequests()).map((r) => r.idempotency_key);
    expect(new Set(keys).size).toBe(1);
    // Square answered with the first refund, so there is still only one.
    expect(await getFirestoreDoc('registrations', 'lost01')).toMatchObject({
      status: 'refunded',
      squareRefundIds: refunded?.['squareRefundIds'],
      refundedAmountCents: 4770,
    });
  });

  it('finishes when the webhook got there before the save', async () => {
    await seedReg('hooks1');
    expect(await squareReportsRefund('rf-first', 'pay-hooks1', 4770)).toBe(200);
    expect((await cancelOwn('hooks1')).data).toEqual({
      outcome: 'cancelled',
      refundedCents: 4770,
    });
    expect(await refundRequests()).toHaveLength(0);
  });

  it('just cancels a free registration', async () => {
    await seedReg('free01', {
      pricePaidCents: 0,
      subtotalCents: 0,
      taxAmountCents: 0,
      squarePaymentId: undefined,
    });
    expect((await cancelOwn('free01')).data).toEqual({
      outcome: 'cancelled',
      refundedCents: 0,
    });
    expect(await getFirestoreDoc('registrations', 'free01')).toMatchObject({
      status: 'cancelled',
    });
    expect(await refundRequests()).toHaveLength(0);
  });

  it('refuses after the date and for a wrong email, with the same answer', async () => {
    await seedReg('soon01', { classId: SOON_CLASS });
    await seedReg('wrong1');

    const late = await cancelOwn('soon01');
    const wrongEmail = await cancelOwn('wrong1', { email: 'other@example.com' });
    const unknown = await cancelOwn('nobody');
    for (const answer of [late, wrongEmail, unknown]) {
      expect(answer.status).toBe(400);
      expect(errorMessage(answer.raw)).toBe(errorMessage(unknown.raw));
    }

    for (const id of ['soon01', 'wrong1']) {
      const stored = await getFirestoreDoc('registrations', id);
      expect(stored).toMatchObject({ status: 'confirmed' });
      expect(stored?.['cancellationRequestedAt']).toBeUndefined();
    }
    expect(await refundRequests()).toHaveLength(0);
    // Triggers still finishing an earlier test's class can queue staff alerts.
    const cancelMail = (await mail()).filter((m) => /cancel/.test(m.template?.name ?? ''));
    expect(cancelMail).toEqual([]);
    const customers = [emailFor('soon01'), emailFor('wrong1'), 'other@example.com'];
    expect((await mail()).filter((m) => customers.includes(m.to ?? ''))).toEqual([]);
  });

  it('hands a payment shared with a moved registration to Katie', async () => {
    await seedReg('moved0', { status: 'cancelled', squarePaymentId: 'pay-moved' });
    await seedReg('moved1', { squarePaymentId: 'pay-moved' });

    expect((await lookup('moved1')).data).toMatchObject({ cancelledBy: 'katie' });
    expect((await cancelOwn('moved1')).data).toEqual({
      outcome: 'requested',
      refundedCents: 0,
    });
    expect(await refundRequests()).toHaveLength(0);
    await expectHandedToKatie('moved1');
    // Asking again changes nothing and emails nobody.
    expect((await cancelOwn('moved1')).data?.outcome).toBe('requested');
    await expectHandedToKatie('moved1');
  });

  it.each([
    ['pos001', { source: 'pos' }],
    ['part01', { refundedAmountCents: 1000, squareRefundIds: ['rf-old'] }],
    ['nopay1', { squarePaymentId: undefined }],
  ])('hands %s to Katie without a refund', async (id, overrides) => {
    await seedReg(id, overrides);
    expect((await cancelOwn(id)).data?.outcome).toBe('requested');
    expect(await refundRequests()).toHaveLength(0);
    await expectHandedToKatie(id);
  });

  it('hands a refund Square refuses to Katie, who can then refund it', async () => {
    await seedReg('fails1');
    await mockPost('/_mock/fail-refunds', { paymentIds: ['pay-fails1'] });

    expect((await cancelOwn('fails1')).data).toEqual({
      outcome: 'requested',
      refundedCents: 0,
    });
    await expectHandedToKatie('fails1');
    expect(
      (await getFirestoreDoc('registrations', 'fails1'))?.['refundedAmountCents']
    ).toBeUndefined();
    expect((await historyOf('fails1'))[0]).toMatchObject({
      type: 'refund-failed',
      byCustomer: true,
    });

    await mockPost('/_mock/fail-refunds');
    const byKatie = await adminCancel({ id: 'fails1', refund: true });
    expect(byKatie.status).toBe(200);
    expect(byKatie.data?.registration).toMatchObject({
      status: 'refunded',
      refundedAmountCents: 4770,
    });
  });

  it('says what went back when only the gift card part fails, and Katie finishes', async () => {
    await seedReg('half01', {
      squarePaymentId: 'pay-half-card',
      squareGiftCardPaymentId: 'pay-half-gift',
      cardPaidCents: 2770,
      giftCardPaidCents: 2000,
    });
    await mockPost('/_mock/fail-refunds', { paymentIds: ['pay-half-gift'] });

    expect((await cancelOwn('half01')).data).toEqual({
      outcome: 'requested',
      refundedCents: 2770,
    });
    await expectHandedToKatie('half01');
    expect(await getFirestoreDoc('registrations', 'half01')).toMatchObject({
      refundedAmountCents: 2770,
    });

    await mockPost('/_mock/fail-refunds');
    const byKatie = await adminCancel({ id: 'half01', refund: true });
    expect(byKatie.status).toBe(200);
    // The card's share is picked up, not refunded again.
    expect(byKatie.data?.registration).toMatchObject({
      status: 'refunded',
      refundedAmountCents: 4770,
    });
    expect(byKatie.data?.registration.squareRefundIds).toHaveLength(2);
  });
});

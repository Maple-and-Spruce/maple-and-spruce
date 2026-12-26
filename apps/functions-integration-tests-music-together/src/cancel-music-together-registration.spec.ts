/**
 * Integration tests for cancelMusicTogetherRegistration (admin).
 *
 * Exercises the refund policy (full minus the $25 fee before the first class,
 * non-refundable after — via the mock Square /v2/refunds), the cancel-guard
 * (scheduled charges flipped to cancelled), and the auth/domain guards.
 */
import {
  createTestUser,
  clearAuthEmulator,
  clearFirestoreEmulator,
  setFirestoreDoc,
  getFirestoreDoc,
  callFunction,
  EMULATOR_CONFIG,
  ADMIN_USER,
  NON_ADMIN_USER,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import type {
  CancelMusicTogetherRegistrationRequest,
  CancelMusicTogetherRegistrationResponse,
} from '@maple/ts/firebase/api-types';

const future = new Date(Date.now() + 7 * 86_400_000);
const pastDate = new Date(Date.now() - 7 * 86_400_000);

function reg(overrides: Record<string, unknown> = {}) {
  return {
    sectionId: 'sec-future',
    parentNames: ['Jamie Rivera'],
    children: [{ name: 'Sky', dob: new Date('2023-04-01') }],
    email: 'cancel@test.com',
    phone: '304-555-1212',
    address: 'somewhere',
    paymentPlan: 'installments',
    policiesAcceptedAt: new Date(),
    pricePaidCents: 13200,
    squarePaymentId: 'mock-payment-cancel',
    squareCustomerId: 'mock-customer-cancel',
    squareCardId: 'ccof:mock-card-cancel',
    status: 'confirmed',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('cancelMusicTogetherRegistration', () => {
  let admin: TestUser;
  let nonAdmin: TestUser;

  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();

    admin = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    nonAdmin = await createTestUser(
      NON_ADMIN_USER.email,
      NON_ADMIN_USER.password
    );
    await setFirestoreDoc('admins', admin.uid, {
      userId: admin.uid,
      email: admin.email,
    });

    // Sections: one whose first class is in the future (refundable), one past.
    await setFirestoreDoc('musicTogetherSections', 'sec-future', {
      name: 'Future Section',
      sessions: [{ dateTime: future }],
      capacityFamilies: 8,
      priceFullCents: 25200,
      visible: true,
      enrollmentActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    await setFirestoreDoc('musicTogetherSections', 'sec-past', {
      name: 'Started Section',
      sessions: [{ dateTime: pastDate }],
      capacityFamilies: 8,
      priceFullCents: 25200,
      visible: true,
      enrollmentActive: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  it('rejects a non-admin caller', async () => {
    await setFirestoreDoc('musicTogetherRegistrations', 'reg-auth', reg());
    const result = await callFunction<CancelMusicTogetherRegistrationRequest>({
      functionName: 'musicTogetherPayments/cancelMusicTogetherRegistration',
      data: { registrationId: 'reg-auth' },
      idToken: nonAdmin.idToken,
    });
    expect(result.status).not.toBe(200);
  });

  it('before first class: refunds paid amount minus $25, cancels scheduled charges', async () => {
    await setFirestoreDoc('musicTogetherRegistrations', 'reg-refund', reg());
    await setFirestoreDoc('musicTogetherScheduledCharges', 'chg-refund', {
      registrationId: 'reg-refund',
      sectionId: 'sec-future',
      installmentNumber: 2,
      amountCents: 13200,
      dueAt: future,
      status: 'scheduled',
      idempotencyKey: 'mt-charge-refund',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const result = await callFunction<
      CancelMusicTogetherRegistrationRequest,
      CancelMusicTogetherRegistrationResponse
    >({
      functionName: 'musicTogetherPayments/cancelMusicTogetherRegistration',
      data: { registrationId: 'reg-refund' },
      idToken: admin.idToken,
    });

    expect(result.status).toBe(200);
    expect(result.data?.status).toBe('refunded');
    expect(result.data?.refundCents).toBe(13200 - 2500);
    expect(String(result.data?.refundId)).toMatch(/^mock-refund-/);
    expect(result.data?.cancelledChargeCount).toBe(1);

    // cancel-guard: the scheduled charge is now cancelled
    const charge = await getFirestoreDoc(
      'musicTogetherScheduledCharges',
      'chg-refund'
    );
    expect(charge?.status).toBe('cancelled');
  });

  it('on/after first class: non-refundable, still cancels', async () => {
    await setFirestoreDoc(
      'musicTogetherRegistrations',
      'reg-started',
      reg({ sectionId: 'sec-past', email: 'started@test.com' })
    );

    const result = await callFunction<
      CancelMusicTogetherRegistrationRequest,
      CancelMusicTogetherRegistrationResponse
    >({
      functionName: 'musicTogetherPayments/cancelMusicTogetherRegistration',
      data: { registrationId: 'reg-started' },
      idToken: admin.idToken,
    });

    expect(result.status).toBe(200);
    expect(result.data?.status).toBe('cancelled');
    expect(result.data?.refundCents).toBe(0);
    expect(result.data?.refundId).toBeUndefined();
  });

  it('rejects an already-cancelled registration', async () => {
    await setFirestoreDoc(
      'musicTogetherRegistrations',
      'reg-done',
      reg({ status: 'cancelled' })
    );
    const result = await callFunction<CancelMusicTogetherRegistrationRequest>({
      functionName: 'musicTogetherPayments/cancelMusicTogetherRegistration',
      data: { registrationId: 'reg-done' },
      idToken: admin.idToken,
    });
    expect(result.status).not.toBe(200);
  });

  it('admin partial refund: refunds the chosen amount, cancels scheduled charges', async () => {
    await setFirestoreDoc(
      'musicTogetherRegistrations',
      'reg-partial',
      reg({ email: 'partial@test.com' })
    );
    await setFirestoreDoc('musicTogetherScheduledCharges', 'chg-partial', {
      registrationId: 'reg-partial',
      sectionId: 'sec-future',
      installmentNumber: 2,
      amountCents: 12000,
      dueAt: future,
      status: 'scheduled',
      idempotencyKey: 'mt-charge-partial',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const result = await callFunction<
      CancelMusicTogetherRegistrationRequest,
      CancelMusicTogetherRegistrationResponse
    >({
      functionName: 'musicTogetherPayments/cancelMusicTogetherRegistration',
      data: { registrationId: 'reg-partial', refundCents: 5000 },
      idToken: admin.idToken,
    });

    expect(result.status).toBe(200);
    expect(result.data?.status).toBe('refunded');
    expect(result.data?.refundCents).toBe(5000);
    expect(String(result.data?.refundId)).toMatch(/^mock-refund-/);
    expect(result.data?.cancelledChargeCount).toBe(1);

    const charge = await getFirestoreDoc(
      'musicTogetherScheduledCharges',
      'chg-partial'
    );
    expect(charge?.status).toBe('cancelled');
    const updated = await getFirestoreDoc(
      'musicTogetherRegistrations',
      'reg-partial'
    );
    expect(updated?.status).toBe('refunded');
  });

  it('admin full refund overrides the $25 policy fee', async () => {
    await setFirestoreDoc(
      'musicTogetherRegistrations',
      'reg-full',
      reg({ email: 'full@test.com' })
    );

    const result = await callFunction<
      CancelMusicTogetherRegistrationRequest,
      CancelMusicTogetherRegistrationResponse
    >({
      functionName: 'musicTogetherPayments/cancelMusicTogetherRegistration',
      data: { registrationId: 'reg-full', refundCents: 13200 },
      idToken: admin.idToken,
    });

    expect(result.status).toBe(200);
    expect(result.data?.status).toBe('refunded');
    expect(result.data?.refundCents).toBe(13200);
  });

  describe('a refund that spans the registration charge and a paid installment', () => {
    // Real lengths. `mock-payment-2` style ids hid a key Square refuses.
    const FIRST = 'bP9mAsEYZUGjjGThc5ndfJKzvLQY';
    const SECOND = 'xR4kTnWQ2VHccLMzr7pdgXNbsYZY';

    async function seed(id: string) {
      await setFirestoreDoc(
        'musicTogetherRegistrations',
        id,
        reg({ email: 'span@test.com', squarePaymentId: `${FIRST}${id.slice(-2)}` })
      );
      const charge = {
        registrationId: id,
        sectionId: 'sec-future',
        amountCents: 13200,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      await setFirestoreDoc('musicTogetherScheduledCharges', `${id}-paid`, {
        ...charge,
        installmentNumber: 2,
        dueAt: pastDate,
        status: 'paid',
        squarePaymentId: `${SECOND}${id.slice(-2)}`,
        idempotencyKey: `mt-charge-${id}-paid`,
      });
      await setFirestoreDoc('musicTogetherScheduledCharges', `${id}-next`, {
        ...charge,
        installmentNumber: 3,
        dueAt: future,
        status: 'scheduled',
        idempotencyKey: `mt-charge-${id}-next`,
      });
    }

    const cancel = (registrationId: string, refundCents: number) =>
      callFunction<
        CancelMusicTogetherRegistrationRequest,
        CancelMusicTogetherRegistrationResponse
      >({
        functionName: 'musicTogetherPayments/cancelMusicTogetherRegistration',
        data: { registrationId, refundCents },
        idToken: admin.idToken,
      });

    const failRefunds = async (paymentIds: string[]) => {
      const res = await fetch(`${EMULATOR_CONFIG.squareMockServerUrl}/_mock/fail-refunds`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentIds }),
      });
      expect(res.status).toBe(200);
    };

    afterEach(() => failRefunds([]));

    it('refunds both, under keys Square accepts', async () => {
      const id = 'AbCdEfGhIjKlMnOpQr01';
      await seed(id);
      const result = await cancel(id, 20000);

      expect(result.status).toBe(200);
      expect(result.data?.status).toBe('refunded');
      expect(result.data?.refundCents).toBe(20000);
      expect(new Set(result.data?.refundIds).size).toBe(2);
    });

    it('shows what went back when the second is refused, and a retry finishes it once', async () => {
      const id = 'AbCdEfGhIjKlMnOpQr02';
      await seed(id);
      await failRefunds([`${SECOND}02`]);

      const failed = await cancel(id, 20000);
      expect(failed.status).not.toBe(200);
      expect(JSON.stringify(failed)).toContain('$132.00 has been refunded so far');

      const partial = await getFirestoreDoc('musicTogetherRegistrations', id);
      expect(partial?.status).toBe('confirmed');
      expect(partial?.refund).toMatchObject({ requestedCents: 20000 });
      const refund = partial?.refund as { accepted: { squareRefundId: string }[] } | undefined;
      const accepted = refund?.accepted ?? [];
      expect(accepted).toHaveLength(1);
      // The family has money back, so the next installment must never run.
      const next = await getFirestoreDoc('musicTogetherScheduledCharges', `${id}-next`);
      expect(next?.status).toBe('cancelled');

      await failRefunds([]);
      const retry = await cancel(id, 20000);
      expect(retry.status).toBe(200);
      expect(retry.data?.refundCents).toBe(20000);
      expect(retry.data?.refundIds?.[0]).toBe(accepted[0]?.squareRefundId);
      expect(retry.data?.refundIds).toHaveLength(2);
      const done = await getFirestoreDoc('musicTogetherRegistrations', id);
      expect(done?.status).toBe('refunded');
    });

    it('picks up a first refund that was never recorded, without a second one', async () => {
      const id = 'AbCdEfGhIjKlMnOpQr03';
      await seed(id);
      const first = await cancel(id, 20000);
      // As if we had crashed after Square answered and before saving.
      await seed(id);
      const again = await cancel(id, 20000);
      expect(again.status).toBe(200);
      expect(again.data?.refundIds).toEqual(first.data?.refundIds);
    });
  });

  it('rejects an over-refund above the captured amount (no state change)', async () => {
    await setFirestoreDoc(
      'musicTogetherRegistrations',
      'reg-over',
      reg({ email: 'over@test.com' })
    );

    const result = await callFunction<CancelMusicTogetherRegistrationRequest>({
      functionName: 'musicTogetherPayments/cancelMusicTogetherRegistration',
      data: { registrationId: 'reg-over', refundCents: 13201 },
      idToken: admin.idToken,
    });

    expect(result.status).not.toBe(200);
    // Registration is untouched — still confirmed.
    const untouched = await getFirestoreDoc(
      'musicTogetherRegistrations',
      'reg-over'
    );
    expect(untouched?.status).toBe('confirmed');
  });
});

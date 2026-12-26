/**
 * Integration tests for createRegistrationCheckoutLink — the Square-hosted
 * checkout fallback (used when the embedded Web Payments SDK can't initialize,
 * e.g. Safari ITP).
 *
 * Exercises the real function against the Firestore emulator + the Square mock
 * server (POST /v2/online-checkout/payment-links). Verifies that it:
 *  - reserves a `pending`, source:'web' registration with the correct pricing,
 *  - returns a Square-hosted checkout URL + the registration id + confirmation #,
 *  - honors class capacity (rejects when full — the shared reservation guard),
 *  - validates input.
 *
 * The pending -> confirmed reconciliation (processPosSale on the payment
 * webhook) is covered by that function's unit tests; the end-to-end redirect
 * flow is covered by the PR-2 e2e.
 */
import {
  clearFirestoreEmulator,
  setFirestoreDoc,
  getFirestoreDoc,
  callFunction,
  PUBLISHED_CLASS,
} from '@maple/firebase/integration-test-utils';
import type {
  CreateRegistrationCheckoutLinkRequest,
  CreateRegistrationCheckoutLinkResponse,
} from '@maple/ts/firebase/api-types';

const CLASS_ID = 'test-checkout-link-class';

const validRequest = (): CreateRegistrationCheckoutLinkRequest => ({
  classId: CLASS_ID,
  customerEmail: 'buyer@test.com',
  customerName: 'Casey Buyer',
  quantity: 1,
});

describe('createRegistrationCheckoutLink', () => {
  beforeEach(async () => {
    await clearFirestoreEmulator();
    await setFirestoreDoc('classes', CLASS_ID, { ...PUBLISHED_CLASS });
  });

  afterAll(async () => {
    await clearFirestoreEmulator();
  });

  it('reserves a pending registration and returns a hosted checkout URL', async () => {
    const result = await callFunction<
      CreateRegistrationCheckoutLinkRequest,
      CreateRegistrationCheckoutLinkResponse
    >({
      functionName: 'createRegistrationCheckoutLink',
      data: validRequest(),
    });

    expect(result.status).toBe(200);
    expect(result.data?.checkoutUrl).toContain('square.link');
    expect(result.data?.confirmationNumber).toMatch(/^MS-/);
    const registrationId = result.data?.registrationId;
    expect(registrationId).toBeTruthy();

    // The spot is held as a pending, source:'web' registration priced with tax.
    const reg = await getFirestoreDoc('registrations', registrationId as string);
    expect(reg).toBeTruthy();
    expect(reg?.status).toBe('pending');
    expect(reg?.source).toBe('web');
    expect(reg?.classId).toBe(CLASS_ID);
    expect(reg?.subtotalCents).toBe(PUBLISHED_CLASS.priceCents);
    // 4500 + 6% WV tax = 4770.
    expect(reg?.pricePaidCents).toBe(4770);
  });

  it('dedups a rapid duplicate: the second call for the same buyer+class is rejected', async () => {
    const first = await callFunction<
      CreateRegistrationCheckoutLinkRequest,
      CreateRegistrationCheckoutLinkResponse
    >({ functionName: 'createRegistrationCheckoutLink', data: validRequest() });
    expect(first.status).toBe(200);

    // Same buyer + class again while the first hold is still pending — must not
    // stack a second hold (which would self-block capacity / burn a discount).
    const second = await callFunction<CreateRegistrationCheckoutLinkRequest>({
      functionName: 'createRegistrationCheckoutLink',
      data: validRequest(),
    });
    expect(second.status).not.toBe(200);
  });

  it('limits how many checkouts one visitor can have open, counting only real holds', async () => {
    // Two addresses in one IPv6 network are one visitor.
    const from = (i: number) => ({ 'x-forwarded-for': `2001:db8:7:7::${i}` });
    const start = (email: string, i: number, classId = CLASS_ID) =>
      callFunction<CreateRegistrationCheckoutLinkRequest>({
        functionName: 'createRegistrationCheckoutLink',
        data: { ...validRequest(), customerEmail: email, classId },
        headers: from(i),
      });

    // A failed start is not counted.
    expect((await start('open-0@example.com', 1, 'no-such-class')).status).not.toBe(200);
    for (let i = 1; i <= 3; i++) {
      expect((await start(`open-${i}@example.com`, i)).status).toBe(200);
    }
    const refused = await start('open-4@example.com', 4);
    expect(refused.status).not.toBe(200);
    expect(JSON.stringify(refused.raw)).toContain('several checkouts');

    // Someone else is not affected.
    const other = await callFunction<CreateRegistrationCheckoutLinkRequest>({
      functionName: 'createRegistrationCheckoutLink',
      data: { ...validRequest(), customerEmail: 'open-5@example.com' },
      headers: { 'x-forwarded-for': '2001:db8:7:8::1' },
    });
    expect(other.status).toBe(200);
  });

  it('rejects when the class is already full (shared capacity guard)', async () => {
    // Capacity 1, already taken by a confirmed registration.
    await setFirestoreDoc('classes', CLASS_ID, {
      ...PUBLISHED_CLASS,
      capacity: 1,
    });
    await setFirestoreDoc('registrations', 'existing-confirmed', {
      classId: CLASS_ID,
      customerEmail: 'taken@test.com',
      customerName: 'Already Registered',
      quantity: 1,
      status: 'confirmed',
      source: 'web',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const result = await callFunction<CreateRegistrationCheckoutLinkRequest>({
      functionName: 'createRegistrationCheckoutLink',
      data: validRequest(),
    });

    expect(result.status).not.toBe(200);
  });

  it('rejects invalid input (missing email)', async () => {
    const result = await callFunction<
      Partial<CreateRegistrationCheckoutLinkRequest>
    >({
      functionName: 'createRegistrationCheckoutLink',
      data: { classId: CLASS_ID, customerName: 'No Email', quantity: 1 },
    });

    expect(result.status).not.toBe(200);
  });
});

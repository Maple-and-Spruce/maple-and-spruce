/**
 * Integration tests for createRegistration Cloud Function.
 *
 * Uses the mock HTTP server for Square payment API calls.
 * The function runs in the Firebase emulator against real Firestore,
 * but Square API calls are intercepted by the mock server via
 * SQUARE_BASE_URL env var.
 */
import {
  createTestUser,
  clearAuthEmulator,
  clearFirestoreEmulator,
  setFirestoreDoc,
  listFirestoreDocs,
  getFirestoreDoc,
  callFunction,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import {
  ADMIN_USER,
  EMULATOR_CONFIG,
} from '@maple/firebase/integration-test-utils';
import type {
  CreateRegistrationRequest,
  CreateRegistrationResponse,
  GetGiftSeatRequest,
  GetGiftSeatResponse,
  UpdateClassRequest,
  UpdateClassResponse,
} from '@maple/ts/firebase/api-types';

/** Future date for test classes */
function futureDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d.toISOString();
}

const TEST_CLASS_ID = 'test-reg-class';
const TEST_CLASS = {
  name: 'Registration Test Pottery',
  description: 'A class for testing the registration flow end to end.',
  dateTime: futureDate(),
  durationMinutes: 120,
  capacity: 5,
  priceCents: 4500,
  skillLevel: 'beginner',
  status: 'published',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

/**
 * Dedicated class for the Meta-attribution tests so they don't consume spots
 * on TEST_CLASS_ID — the discount/capacity tests below assert against its
 * remaining capacity.
 */
const ATTRIBUTION_CLASS_ID = 'test-reg-attribution-class';

const FREE_CLASS_ID = 'test-reg-free-class';
const FREE_CLASS = {
  ...TEST_CLASS,
  name: 'Free Community Workshop',
  priceCents: 0,
};

describe('createRegistration', () => {
  let adminUser: TestUser;

  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();

    adminUser = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);

    await setFirestoreDoc('admins', adminUser.uid, {
      userId: adminUser.uid,
      email: adminUser.email,
    });

    // Seed test classes directly into Firestore
    await setFirestoreDoc('classes', TEST_CLASS_ID, TEST_CLASS);
    await setFirestoreDoc('classes', FREE_CLASS_ID, FREE_CLASS);
    await setFirestoreDoc('classes', ATTRIBUTION_CLASS_ID, {
      ...TEST_CLASS,
      name: 'Attribution Test Pottery',
      capacity: 10,
    });
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  describe('Happy path', () => {
    it('should create a registration with payment', async () => {
      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: TEST_CLASS_ID,
          customerEmail: 'student@test.com',
          customerName: 'Test Student',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      expect(result.status).toBe(200);
      expect(result.data?.registration).toBeDefined();
      expect(result.data?.registration.classId).toBe(TEST_CLASS_ID);
      expect(result.data?.registration.customerEmail).toBe('student@test.com');
      expect(result.data?.registration.customerName).toBe('Test Student');
      expect(result.data?.registration.quantity).toBe(1);
      expect(result.data?.registration.status).toBe('confirmed');
      // 4500 base + 6% tax = 4770
      expect(result.data?.registration.pricePaidCents).toBe(4770);
      expect(result.data?.confirmationNumber).toBeDefined();
      expect(result.data?.confirmationNumber).toMatch(/^MS-[A-Z0-9]{6}$/);
    });

    it('saves a seat as a gift, and the emailed link opens its card', async () => {
      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: ATTRIBUTION_CLASS_ID,
          customerEmail: 'gift-buyer@example.com',
          customerName: 'Robin Ashfield',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
          gift: {
            recipientName: 'Olive',
            recipientEmail: 'olive@example.com',
            message: 'Have fun!',
            sendTo: 'recipient',
          },
        },
      });
      expect(result.status).toBe(200);
      const id = result.data?.registration.id as string;

      const buyerMail = await getFirestoreDoc('mail', `registration-confirmation-${id}`);
      const buyerTemplate = buyerMail?.['template'] as
        | { data: Record<string, string> }
        | undefined;
      const buyerData = buyerTemplate?.data ?? {};
      expect(buyerMail?.['to']).toBe('gift-buyer@example.com');
      expect(buyerData['giftFor']).toBe('Olive');
      const giftMail = await getFirestoreDoc('mail', `registration-confirmation-${id}-gift`);
      expect(giftMail?.['to']).toBe('olive@example.com');

      const link = new URL(buyerData['giftPrintUrl']);
      expect(link.pathname).toBe('/gift-seat');
      const openCard = (token: string) =>
        callFunction<GetGiftSeatRequest, GetGiftSeatResponse>({
          functionName: 'publicSite/getGiftSeat',
          data: { token },
        });
      const card = await openCard(link.hash.slice(1));
      expect(card.status).toBe(200);
      expect(card.data).toMatchObject({
        recipientName: 'Olive',
        fromName: 'Robin Ashfield',
        message: 'Have fun!',
        className: 'Attribution Test Pottery',
      });
      expect(card.data?.classDate).toBeTruthy();

      const forged = await openCard(`${id}.${'x'.repeat(32)}`);
      expect(forged.status).not.toBe(200);
    });

    /**
     * `_fbp` / `_fbc` only exist in the browser, so the widget snapshots them
     * into `metaAttribution` and the server must PERSIST them on the
     * registration — that's the only way `sendRegistrationConversion` (a
     * Firestore trigger with no HTTP context) can put them on the Meta CAPI
     * `Purchase` event. Before this they were read but never written.
     */
    it('persists browser Meta attribution and request context for CAPI', async () => {
      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: ATTRIBUTION_CLASS_ID,
          customerEmail: 'attributed@test.com',
          customerName: 'Attributed Student',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
          metaAttribution: {
            fbp: 'fb.1.1700000000000.9999',
            fbc: 'fb.1.1700000000000.IwARtestclick',
            eventSourceUrl: 'https://example.com/classes/pottery',
          },
          gaAttribution: {
            clientId: '1234567890.1700000000',
            sessionId: '1700000000',
          },
        },
        headers: {
          'x-forwarded-for': '203.0.113.42, 198.51.100.4',
          'user-agent': 'IntegrationTestAgent/1.0',
        },
      });

      expect(result.status).toBe(200);
      const registrationId = result.data?.registration.id as string;
      const persisted = await getFirestoreDoc('registrations', registrationId);

      expect(persisted).toMatchObject({
        fbp: 'fb.1.1700000000000.9999',
        fbc: 'fb.1.1700000000000.IwARtestclick',
        eventSourceUrl: 'https://example.com/classes/pottery',
        // Left-most x-forwarded-for entry is the real client.
        clientIp: '203.0.113.42',
        clientUserAgent: 'IntegrationTestAgent/1.0',
        // GA4 ids, read by the same trigger for the server-side GA4 purchase.
        gaClientId: '1234567890.1700000000',
        gaSessionId: '1700000000',
      });
    });

    it('stores explicit nulls when no attribution was captured', async () => {
      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: ATTRIBUTION_CLASS_ID,
          customerEmail: 'noattribution@test.com',
          customerName: 'No Attribution',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      expect(result.status).toBe(200);
      const persisted = await getFirestoreDoc(
        'registrations',
        result.data?.registration.id as string
      );
      expect(persisted).toMatchObject({
        fbp: null,
        fbc: null,
        eventSourceUrl: null,
        gaClientId: null,
        gaSessionId: null,
      });
    });

    it('should create a registration for a free class without payment', async () => {
      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: FREE_CLASS_ID,
          customerEmail: 'freebie@test.com',
          customerName: 'Free Student',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      expect(result.status).toBe(200);
      expect(result.data?.registration).toBeDefined();
      expect(result.data?.registration.status).toBe('confirmed');
      expect(result.data?.registration.pricePaidCents).toBe(0);
    });

    it('should support group registrations', async () => {
      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: TEST_CLASS_ID,
          customerEmail: 'group@test.com',
          customerName: 'Group Leader',
          quantity: 2,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      expect(result.status).toBe(200);
      expect(result.data?.registration.quantity).toBe(2);
      // Price should be multiplied by quantity: 4500 * 2 + 6% tax = 9540
      expect(result.data?.registration.pricePaidCents).toBe(9540);
    });

    it('should persist additionalAttendees and queue per-attendee emails', async () => {
      const MULTI_CLASS_ID = 'test-reg-multi-class';
      await setFirestoreDoc('classes', MULTI_CLASS_ID, {
        ...TEST_CLASS,
        name: 'Multi Attendee Class',
        capacity: 10,
      });

      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: MULTI_CLASS_ID,
          customerEmail: 'registrant@test.com',
          customerName: 'Pat Registrant',
          quantity: 3,
          additionalAttendees: [
            { name: 'Alice Friend', email: 'alice@test.com' },
            { name: 'Bob Friend' },
          ],
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      expect(result.status).toBe(200);
      expect(result.data?.registration.quantity).toBe(3);
      expect(result.data?.registration.additionalAttendees).toEqual([
        { name: 'Alice Friend', email: 'alice@test.com' },
        { name: 'Bob Friend' },
      ]);

      const mailDocs = await listFirestoreDocs('mail');
      type MailDocData = {
        to?: string;
        message?: unknown;
        template?: {
          name?: string;
          data?: Record<string, unknown>;
        };
      };
      const findMailTo = (email: string): MailDocData | undefined =>
        (mailDocs.find((d) => (d.data as MailDocData).to === email)?.data as
          | MailDocData
          | undefined);

      const registrantMail = findMailTo('registrant@test.com');
      const attendeeMail = findMailTo('alice@test.com');

      expect(registrantMail?.template?.name).toBe('registration-confirmation');
      expect(registrantMail?.template?.data?.extrasWithoutEmailCount).toBe(1);
      // The class is a month out, so the free cancellation date (two weeks
      // before) is still ahead and the email names it with a cancel link.
      expect(registrantMail?.template?.data?.freeCancellationUntil).toMatch(
        /^\w{3}, \w{3} \d{1,2} at \d{1,2}:\d{2} [AP]M$/
      );
      expect(registrantMail?.template?.data?.cancelUrl).toMatch(
        /^https:\/\/mapleandsprucefolkarts\.com\/cancel\?confirmation=MS-/
      );
      // Full attendee roster (primary purchaser first, then additional
      // attendees) is included so the registrant can see who they signed up.
      expect(registrantMail?.template?.data?.attendees).toEqual([
        { name: 'Pat Registrant', email: 'registrant@test.com' },
        { name: 'Alice Friend', email: 'alice@test.com' },
        { name: 'Bob Friend' },
      ]);

      expect(attendeeMail?.template?.name).toBe(
        'registration-confirmation-attendee'
      );
      expect(attendeeMail?.template?.data?.attendeeName).toBe('Alice Friend');
      expect(attendeeMail?.template?.data?.registrantName).toBe(
        'Pat Registrant'
      );
      // Class details only — no payment fields.
      expect(attendeeMail?.template?.data?.amountPaid).toBeUndefined();
      expect(attendeeMail?.template?.data?.subtotal).toBeUndefined();

      // Both offer Google / Outlook calendar links, and neither carries an
      // .ics attachment (iCloud's filter has rejected one).
      for (const mail of [registrantMail, attendeeMail]) {
        expect(mail?.message).toBeUndefined();
        const links = mail?.template?.data?.calendarLinks as
          | { google?: string; outlook?: string }[]
          | undefined;
        expect(links?.length).toBeGreaterThan(0);
        expect(links?.[0]?.google).toContain(
          String(result.data?.confirmationNumber)
        );
        expect(links?.[0]?.outlook).toMatch(/^https:\/\/outlook\.live\.com\//);
      }
    });

    it('should reject when quantity disagrees with additionalAttendees length', async () => {
      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: TEST_CLASS_ID,
          customerEmail: 'mismatch@test.com',
          customerName: 'Mismatch User',
          quantity: 3,
          additionalAttendees: [{ name: 'Solo Friend' }],
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      expect(result.status).not.toBe(200);
    });
  });

  /**
   * A slow checkout invites a second press of pay, a reload or a second tab.
   * Each used to be a new registration and a new charge on the same card.
   */
  describe('One registration per email per class', () => {
    const REPEAT_CLASS_ID = 'test-reg-repeat-class';
    const request = (
      overrides: Partial<CreateRegistrationRequest> = {}
    ): CreateRegistrationRequest => ({
      classId: REPEAT_CLASS_ID,
      customerEmail: 'repeat@test.com',
      customerName: 'Repeat Buyer',
      quantity: 1,
      paymentNonce: 'cnon:card-nonce-ok',
      ...overrides,
    });
    const mine = async () =>
      (await listFirestoreDocs('registrations')).filter(
        (r) => r.data['classId'] === REPEAT_CLASS_ID
      );

    beforeAll(async () => {
      await setFirestoreDoc('classes', REPEAT_CLASS_ID, {
        ...TEST_CLASS,
        name: 'Repeat Workshop',
        capacity: 10,
      });
    });

    it('refuses a second registration by the same email without charging, and allows it when the buyer chooses to', async () => {
      const first = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({ functionName: 'createRegistration', data: request() });
      expect(first.status).toBe(200);

      // Same email, other case: an impatient second submission.
      const second = await callFunction<CreateRegistrationRequest>({
        functionName: 'createRegistration',
        data: request({ customerEmail: 'Repeat@Test.com' }),
      });
      expect(second.status).not.toBe(200);
      expect(JSON.stringify(second.error)).toContain(
        'already registered for this class'
      );
      expect(await mine()).toHaveLength(1);

      // The family meant it (another child): it goes through.
      const again = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: request({ registerAgain: true }),
      });
      expect(again.status).toBe(200);
      expect(again.data?.registration.status).toBe('confirmed');
      const regs = await mine();
      expect(regs).toHaveLength(2);
      expect(regs.every((r) => r.data['status'] === 'confirmed')).toBe(true);
    });

    it('refuses while an earlier payment by that email is still pending, even when asked to register again', async () => {
      await setFirestoreDoc('registrations', 'repeat-pending-hold', {
        classId: REPEAT_CLASS_ID,
        customerEmail: 'inflight@test.com',
        customerName: 'In Flight',
        quantity: 1,
        status: 'pending',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const result = await callFunction<CreateRegistrationRequest>({
        functionName: 'createRegistration',
        data: request({ customerEmail: 'inflight@test.com', registerAgain: true }),
      });
      expect(result.status).not.toBe(200);
      expect(JSON.stringify(result.error)).toContain('still going through');
    });
  });

  describe('Capacity enforcement', () => {
    const SMALL_CLASS_ID = 'test-reg-small-class';

    beforeAll(async () => {
      await setFirestoreDoc('classes', SMALL_CLASS_ID, {
        ...TEST_CLASS,
        name: 'Tiny Workshop',
        capacity: 2,
      });
    });

    it('should reject registration when class is full', async () => {
      // Fill the class
      await callFunction<CreateRegistrationRequest>({
        functionName: 'createRegistration',
        data: {
          classId: SMALL_CLASS_ID,
          customerEmail: 'first@test.com',
          customerName: 'First Student',
          quantity: 2,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      // Try to register when full
      const result = await callFunction<CreateRegistrationRequest>({
        functionName: 'createRegistration',
        data: {
          classId: SMALL_CLASS_ID,
          customerEmail: 'late@test.com',
          customerName: 'Late Student',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      expect(result.status).not.toBe(200);
    });

    it('should reject group registration exceeding remaining spots', async () => {
      const LIMITED_CLASS_ID = 'test-reg-limited-class';
      await setFirestoreDoc('classes', LIMITED_CLASS_ID, {
        ...TEST_CLASS,
        name: 'Limited Workshop',
        capacity: 3,
      });

      // Take 2 spots
      await callFunction<CreateRegistrationRequest>({
        functionName: 'createRegistration',
        data: {
          classId: LIMITED_CLASS_ID,
          customerEmail: 'pair@test.com',
          customerName: 'Pair Student',
          quantity: 2,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      // Try to take 2 more (only 1 remaining)
      const result = await callFunction<CreateRegistrationRequest>({
        functionName: 'createRegistration',
        data: {
          classId: LIMITED_CLASS_ID,
          customerEmail: 'overflow@test.com',
          customerName: 'Overflow Student',
          quantity: 2,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      expect(result.status).not.toBe(200);
    });
  });

  describe('Validation', () => {
    it('should reject missing classId', async () => {
      const result = await callFunction({
        functionName: 'createRegistration',
        data: {
          customerEmail: 'test@test.com',
          customerName: 'Test',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
      expect(result.status).not.toBe(200);
    });

    it('should reject missing customerEmail', async () => {
      const result = await callFunction({
        functionName: 'createRegistration',
        data: {
          classId: TEST_CLASS_ID,
          customerName: 'Test',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
      expect(result.status).not.toBe(200);
    });

    it('should reject non-existent class', async () => {
      const result = await callFunction<CreateRegistrationRequest>({
        functionName: 'createRegistration',
        data: {
          classId: 'nonexistent-class',
          customerEmail: 'test@test.com',
          customerName: 'Test',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
      expect(result.status).not.toBe(200);
    });

    it('should reject registration for draft class', async () => {
      const DRAFT_CLASS_ID = 'test-reg-draft-class';
      await setFirestoreDoc('classes', DRAFT_CLASS_ID, {
        ...TEST_CLASS,
        name: 'Draft Class',
        status: 'draft',
      });

      const result = await callFunction<CreateRegistrationRequest>({
        functionName: 'createRegistration',
        data: {
          classId: DRAFT_CLASS_ID,
          customerEmail: 'test@test.com',
          customerName: 'Test',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
      expect(result.status).not.toBe(200);
    });

    it('should reject zero quantity', async () => {
      const result = await callFunction({
        functionName: 'createRegistration',
        data: {
          classId: TEST_CLASS_ID,
          customerEmail: 'test@test.com',
          customerName: 'Test',
          quantity: 0,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
      expect(result.status).not.toBe(200);
    });
  });

  describe('Discount application', () => {
    // Quantity-tier tests need their own class — TEST_CLASS_ID has only 5 spots
    // and earlier tests in this file fill it before we get here.
    const PAIR_TEST_CLASS_ID = 'test-reg-pair-class';

    beforeAll(async () => {
      // Legacy-shape doc (no appliesTo/nthSlot) — verifies repo defaults
      // back-fill 'order' so existing discounts continue to work.
      await setFirestoreDoc('discounts', 'test-discount-percent', {
        code: 'TESTDISCOUNT',
        type: 'percent',
        description: '50% off for testing',
        status: 'active',
        percent: 50,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      // Quantity-tier: 50% off second slot onward
      await setFirestoreDoc('discounts', 'test-discount-pair', {
        code: 'PAIRDEAL',
        type: 'percent',
        description: 'Bring a friend — 50% off second slot',
        status: 'active',
        appliesTo: 'nth-slot-onward',
        nthSlot: 2,
        percent: 50,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      // Dedicated class with extra capacity for the pair-pricing tests.
      await setFirestoreDoc('classes', PAIR_TEST_CLASS_ID, {
        ...TEST_CLASS,
        name: 'Pair Pricing Workshop',
        capacity: 10,
      });
    });

    it('THE POINT: refuses a Music Together code at class checkout (legacy #791)', async () => {
      // MT settles to Stephanie's separate Square account. Honoring her
      // pilot code here would discount a craft class against another
      // business's promotion — and the customer would be charged an amount
      // nobody authorized. Rejected on the same branch as an unknown code.
      await setFirestoreDoc('discounts', 'test-discount-mt-scoped', {
        code: 'MTSCOPED',
        description: 'Music Together pilot — half off',
        type: 'percent',
        percent: 50,
        status: 'active',
        program: 'music-together',
        appliesTo: 'order',
        nthSlot: 1,
        usageLimit: null,
        usageCount: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const result = await callFunction<CreateRegistrationRequest>({
        functionName: 'createRegistration',
        data: {
          classId: TEST_CLASS_ID,
          customerEmail: 'mt-code-at-classes@test.com',
          customerName: 'Wrong Program',
          quantity: 1,
          discountCode: 'MTSCOPED',
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      // Fails outright rather than silently charging full price — the
      // customer was shown a discounted total by the widget.
      expect(result.status).not.toBe(200);

      // No seat taken, and the MT code's usage was not consumed.
      const registrations = (await listFirestoreDocs('registrations'))
        .map((r) => r.data as Record<string, unknown>)
        .filter((r) => r.customerEmail === 'mt-code-at-classes@test.com');
      expect(registrations).toHaveLength(0);

      const code = await getFirestoreDoc('discounts', 'test-discount-mt-scoped');
      expect(code?.usageCount).toBe(0);
    });

    it('should apply discount code to registration', async () => {
      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: TEST_CLASS_ID,
          customerEmail: 'discount@test.com',
          customerName: 'Discount Student',
          quantity: 1,
          discountCode: 'TESTDISCOUNT',
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      expect(result.status).toBe(200);
      expect(result.data?.registration).toBeDefined();
      // 50% off $45 = $22.50 + 6% tax = 2385 cents
      expect(result.data?.registration.pricePaidCents).toBe(2385);
      expect(result.data?.registration.discountCode).toBe('TESTDISCOUNT');
    });

    it('should not discount when quantity-tier code is below threshold', async () => {
      // PAIRDEAL discounts slot 2+; at qty=1 nothing is discounted.
      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: PAIR_TEST_CLASS_ID,
          customerEmail: 'pair-solo@test.com',
          customerName: 'Solo Student',
          quantity: 1,
          discountCode: 'PAIRDEAL',
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      expect(result.status).toBe(200);
      // 4500 base + 6% tax = 4770; no discount applied
      expect(result.data?.registration.pricePaidCents).toBe(4770);
      // Code is silently ignored at sub-threshold quantities (no discount stored)
      expect(result.data?.registration.discountAmountCents ?? 0).toBe(0);
    });

    it('should apply quantity-tier discount only to slots from nthSlot onward', async () => {
      // qty=2 × $45 = $90 base; slot 2 gets 50% off ($22.50 off);
      // subtotal $67.50; +6% tax → $71.55 = 7155 cents
      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: PAIR_TEST_CLASS_ID,
          customerEmail: 'pair-duo@test.com',
          customerName: 'Pair Student',
          quantity: 2,
          discountCode: 'PAIRDEAL',
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });

      expect(result.status).toBe(200);
      expect(result.data?.registration.discountCode).toBe('PAIRDEAL');
      expect(result.data?.registration.discountAmountCents).toBe(2250);
      expect(result.data?.registration.subtotalCents).toBe(6750);
      expect(result.data?.registration.pricePaidCents).toBe(7155);
    });
  });

  describe('Atomic redemption (single-use codes)', () => {
    // Each test seeds a fresh single-use discount and a fresh class so
    // tests don't share state. The class needs enough capacity for two
    // concurrent registrations.
    const REDEEM_CLASS_ID = 'test-reg-redeem-class';

    beforeAll(async () => {
      await setFirestoreDoc('classes', REDEEM_CLASS_ID, {
        ...TEST_CLASS,
        name: 'Atomic Redemption Workshop',
        capacity: 20,
      });
    });

    it('redeems a single-use code on the first attempt and rejects the second', async () => {
      // Fresh single-use code for this test.
      await setFirestoreDoc('discounts', 'test-discount-single-use-A', {
        code: 'SINGLEUSE-A',
        type: 'percent',
        description: 'single-use, sequential redemption',
        status: 'active',
        appliesTo: 'order',
        nthSlot: 1,
        usageLimit: 1,
        usageCount: 0,
        percent: 50,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const first = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: REDEEM_CLASS_ID,
          customerEmail: 'first@test.com',
          customerName: 'First Redeemer',
          quantity: 1,
          discountCode: 'SINGLEUSE-A',
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
      expect(first.status).toBe(200);
      expect(first.data?.registration.discountCode).toBe('SINGLEUSE-A');
      expect(first.data?.registration.discountAmountCents).toBe(2250);

      const second = await callFunction<CreateRegistrationRequest>({
        functionName: 'createRegistration',
        data: {
          classId: REDEEM_CLASS_ID,
          customerEmail: 'second@test.com',
          customerName: 'Second Redeemer',
          quantity: 1,
          discountCode: 'SINGLEUSE-A',
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
      // Customer included the code in the request, expecting the discounted
      // price they saw in the preview. The code is now exhausted, so the
      // registration MUST fail rather than silently charge them full price.
      expect(second.status).not.toBe(200);
    });

    it('rejects a concurrent second redemption when both pass the pre-flight check', async () => {
      // This test seeds a discount, then fires two registration requests
      // *in parallel* to force them through the transaction at the same
      // time. Both will pass the pre-transaction lookup (usageCount=0),
      // but Firestore's transactional check inside create-registration
      // must allow exactly one to succeed.
      await setFirestoreDoc('discounts', 'test-discount-single-use-B', {
        code: 'SINGLEUSE-B',
        type: 'percent',
        description: 'single-use, concurrent redemption',
        status: 'active',
        appliesTo: 'order',
        nthSlot: 1,
        usageLimit: 1,
        usageCount: 0,
        percent: 50,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const both = await Promise.all([
        callFunction<CreateRegistrationRequest, CreateRegistrationResponse>({
          functionName: 'createRegistration',
          data: {
            classId: REDEEM_CLASS_ID,
            customerEmail: 'racer-1@test.com',
            customerName: 'Racer One',
            quantity: 1,
            discountCode: 'SINGLEUSE-B',
            paymentNonce: 'cnon:card-nonce-ok',
          },
        }),
        callFunction<CreateRegistrationRequest, CreateRegistrationResponse>({
          functionName: 'createRegistration',
          data: {
            classId: REDEEM_CLASS_ID,
            customerEmail: 'racer-2@test.com',
            customerName: 'Racer Two',
            quantity: 1,
            discountCode: 'SINGLEUSE-B',
            paymentNonce: 'cnon:card-nonce-ok',
          },
        }),
      ]);

      // Exactly one redemption succeeds; the other call must FAIL —
      // never silently fall back to full price (the customer didn't
      // consent to that charge). The loser hits one of two paths:
      //   (a) both pre-flight reads see usageCount=0; both enter the
      //       transaction; Firestore aborts one; the loser retries,
      //       re-reads usageCount=1, throws inside the transaction.
      //   (b) loser's pre-flight read happens after the winner commits;
      //       lookup says invalid → throws before the transaction.
      // Either way the loser returns non-200.
      const redeemed = both.filter(
        (r) => r.status === 200 && r.data?.registration.discountCode === 'SINGLEUSE-B'
      );
      expect(redeemed.length).toBe(1);
      expect(redeemed[0].data?.registration.discountAmountCents).toBe(2250);

      const loser = both.find((r) => r !== redeemed[0])!;
      expect(loser.status).not.toBe(200);
    });
  });

  describe('A failed payment', () => {
    // What the family is left with after Square refuses the card: a message
    // in plain words, and a discount code they can still use.
    const DECLINE_CLASS_ID = 'test-reg-decline-class';

    async function declineNextPayment(code: string): Promise<void> {
      await fetch(`${EMULATOR_CONFIG.squareMockServerUrl}/_mock/decline-next-payment`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
    }

    function payWith(email: string, discountCode?: string) {
      return callFunction<CreateRegistrationRequest, CreateRegistrationResponse>({
        functionName: 'createRegistration',
        data: {
          classId: DECLINE_CLASS_ID,
          customerEmail: email,
          customerName: 'Robin Ashfield',
          quantity: 1,
          discountCode,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
    }

    beforeAll(async () => {
      await setFirestoreDoc('classes', DECLINE_CLASS_ID, {
        ...TEST_CLASS,
        name: 'Declined Card Workshop',
        capacity: 20,
      });
    });

    it('THE POINT: a single-use code survives a declined card', async () => {
      await setFirestoreDoc('discounts', 'test-discount-decline', {
        code: 'ONCE-DECLINED',
        type: 'percent',
        description: 'single-use, card declined on the first try',
        status: 'active',
        appliesTo: 'order',
        nthSlot: 1,
        usageLimit: 1,
        usageCount: 0,
        percent: 50,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      await declineNextPayment('CARD_DECLINED');
      const declined = await payWith('declined-once@example.com', 'ONCE-DECLINED');
      expect(declined.status).not.toBe(200);
      expect(JSON.stringify(declined.raw)).toContain(
        'Your card was declined. Please try a different card.'
      );
      const afterDecline = await getFirestoreDoc('discounts', 'test-discount-decline');
      expect(Number(afterDecline?.['usageCount'])).toBe(0);

      // Same family, same code, a card that works.
      const retry = await payWith('declined-once@example.com', 'ONCE-DECLINED');
      expect(retry.status).toBe(200);
      expect(retry.data?.registration.discountCode).toBe('ONCE-DECLINED');
      expect(retry.data?.registration.discountAmountCents).toBe(2250);
      const afterRetry = await getFirestoreDoc('discounts', 'test-discount-decline');
      expect(Number(afterRetry?.['usageCount'])).toBe(1);
    });

    it("never shows Square's own wording for a code we do not know", async () => {
      await declineNextPayment('SOME_FUTURE_SQUARE_CODE');
      const result = await payWith('unknown-code@example.com');
      expect(result.status).not.toBe(200);
      const shown = JSON.stringify(result.raw);
      expect(shown).toContain("We couldn't process this payment.");
      expect(shown).not.toContain('SOME_FUTURE_SQUARE_CODE');
      expect(shown).not.toContain('Mock decline');

      // Staff still get the code, on the cancelled registration.
      const registrations = await listFirestoreDocs('registrations');
      const failed = registrations.find(
        (r) => r.data['customerEmail'] === 'unknown-code@example.com'
      );
      expect(failed?.data['status']).toBe('cancelled');
      expect(String(failed?.data['notes'])).toContain('SOME_FUTURE_SQUARE_CODE');
    });

    it('says ZIP code, the only address field the card form has', async () => {
      await declineNextPayment('ADDRESS_VERIFICATION_FAILURE');
      const result = await payWith('zip-mismatch@example.com');
      expect(result.status).not.toBe(200);
      expect(JSON.stringify(result.raw)).toContain('Please check the ZIP code');
    });
  });

  describe('Referral program (auto-generated codes in confirmation email)', () => {
    const REFERRAL_OFF_CLASS_ID = 'test-reg-referral-off-class';
    const REFERRAL_ON_CLASS_ID = 'test-reg-referral-on-class';
    const FRIEND_CLASS_ID = 'test-reg-friend-class';

    beforeAll(async () => {
      // Class WITHOUT referralDiscount — control case.
      await setFirestoreDoc('classes', REFERRAL_OFF_CLASS_ID, {
        ...TEST_CLASS,
        name: 'No-Referral Workshop',
        capacity: 10,
      });

      // Class WITH referralDiscount — opted in.
      await setFirestoreDoc('classes', REFERRAL_ON_CLASS_ID, {
        ...TEST_CLASS,
        name: 'Referral Workshop',
        capacity: 10,
        referralDiscount: {
          percent: 50,
          expiresAfterDays: 60,
        },
      });

      // Class for the friend to redeem the referral code on.
      await setFirestoreDoc('classes', FRIEND_CLASS_ID, {
        ...TEST_CLASS,
        name: 'Friend Workshop',
        capacity: 10,
      });
    });

    it('does not create a referral code for classes without referralDiscount', async () => {
      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: REFERRAL_OFF_CLASS_ID,
          customerEmail: 'no-referral@test.com',
          customerName: 'No Referral',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
      expect(result.status).toBe(200);
      const registrationId = result.data?.registration.id;

      // No discount doc was generated from this registration.
      const discounts = await listFirestoreDocs('discounts');
      const generated = discounts.filter(
        (d) => d.data.generatedFromRegistrationId === registrationId
      );
      expect(generated.length).toBe(0);

      // Mail doc for this registration has no referralCode field.
      const mail = await listFirestoreDocs('mail');
      const ours = mail.find((m) => {
        const tmpl = m.data.template as { data?: { confirmationNumber?: string } } | undefined;
        return tmpl?.data?.confirmationNumber === result.data?.confirmationNumber;
      });
      expect(ours).toBeDefined();
      const tmpl = ours!.data.template as { data: Record<string, unknown> };
      expect(tmpl.data.referralCode).toBeFalsy();
    });

    it('generates a single-use referral code and includes it in the email payload', async () => {
      const result = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: REFERRAL_ON_CLASS_ID,
          customerEmail: 'referrer@test.com',
          customerName: 'Referrer Person',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
      expect(result.status).toBe(200);
      const registrationId = result.data?.registration.id;

      // Exactly one discount doc was generated for this registration.
      const discounts = await listFirestoreDocs('discounts');
      const generated = discounts.filter(
        (d) => d.data.generatedFromRegistrationId === registrationId
      );
      expect(generated.length).toBe(1);
      const referral = generated[0].data;
      expect(referral.code).toMatch(/^FR-[A-Z0-9]{6}$/);
      expect(referral.type).toBe('percent');
      expect(referral.percent).toBe(50);
      expect(referral.usageLimit).toBe(1);
      expect(referral.usageCount).toBe(0);
      expect(referral.appliesTo).toBe('order');
      expect(referral.status).toBe('active');
      // expiresAt is ~60 days out; allow a generous window for test timing.
      expect(referral.expiresAt).toBeDefined();

      // Mail doc has the same code in its template payload.
      const mail = await listFirestoreDocs('mail');
      const ours = mail.find((m) => {
        const tmpl = m.data.template as { data?: { confirmationNumber?: string } } | undefined;
        return tmpl?.data?.confirmationNumber === result.data?.confirmationNumber;
      });
      expect(ours).toBeDefined();
      const tmpl = ours!.data.template as { data: Record<string, unknown> };
      expect(tmpl.data.referralCode).toBe(referral.code);
      expect(tmpl.data.referralPercent).toBe(50);
      expect(typeof tmpl.data.referralExpires).toBe('string');
    });

    it('generated code is redeemable as a single-use discount on a different class', async () => {
      // First, generate a referral code via the referrer's registration.
      const referrer = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: REFERRAL_ON_CLASS_ID,
          customerEmail: 'referrer-2@test.com',
          customerName: 'Second Referrer',
          quantity: 1,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
      expect(referrer.status).toBe(200);
      const referrerRegId = referrer.data?.registration.id;

      const discounts = await listFirestoreDocs('discounts');
      const generated = discounts.find(
        (d) => d.data.generatedFromRegistrationId === referrerRegId
      );
      expect(generated).toBeDefined();
      const code = generated!.data.code as string;

      // Friend uses the code on a different class.
      const friend = await callFunction<
        CreateRegistrationRequest,
        CreateRegistrationResponse
      >({
        functionName: 'createRegistration',
        data: {
          classId: FRIEND_CLASS_ID,
          customerEmail: 'friend@test.com',
          customerName: 'The Friend',
          quantity: 1,
          discountCode: code,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
      expect(friend.status).toBe(200);
      expect(friend.data?.registration.discountCode).toBe(code);
      // 50% off $45 = $22.50 + 6% tax = 2385 cents
      expect(friend.data?.registration.pricePaidCents).toBe(2385);

      // Second redemption of the same code must fail (single-use).
      const friendOfFriend = await callFunction<CreateRegistrationRequest>({
        functionName: 'createRegistration',
        data: {
          classId: FRIEND_CLASS_ID,
          customerEmail: 'friend-of-friend@test.com',
          customerName: 'Friend of Friend',
          quantity: 1,
          discountCode: code,
          paymentNonce: 'cnon:card-nonce-ok',
        },
      });
      expect(friendOfFriend.status).not.toBe(200);
    });
  });

  describe('Private group hours', () => {
    const HOURS_CLASS_ID = 'test-reg-private-hours';
    // Two hours, a week out: one group each.
    const base = new Date();
    base.setUTCDate(base.getUTCDate() + 7);
    base.setUTCHours(15, 0, 0, 0);
    const hourA = base.toISOString();
    const hourB = new Date(base.getTime() + 90 * 60_000).toISOString();

    beforeAll(async () => {
      await setFirestoreDoc('classes', HOURS_CLASS_ID, {
        ...TEST_CLASS,
        name: 'Ornament Party Test',
        format: 'privateHours',
        sessions: [{ dateTime: hourA }, { dateTime: hourB }],
        durationMinutes: 60,
        capacity: 12,
        priceCents: 6000,
      });
    });

    const book = (overrides: Partial<CreateRegistrationRequest>) =>
      callFunction<CreateRegistrationRequest, CreateRegistrationResponse>({
        functionName: 'createRegistration',
        data: {
          classId: HOURS_CLASS_ID,
          customerEmail: 'host-a@test.com',
          customerName: 'Host A',
          quantity: 1,
          slotStart: hourA,
          groupSize: 8,
          paymentNonce: 'cnon:card-nonce-ok',
          ...overrides,
        },
      });

    it('books one hour for the whole group at the group price', async () => {
      const result = await book({});

      expect(result.status).toBe(200);
      const reg = result.data?.registration;
      expect(reg?.quantity).toBe(1);
      expect(reg?.subtotalCents).toBe(6000);
      expect(reg?.groupSize).toBe(8);

      const persisted = await getFirestoreDoc('registrations', reg?.id as string);
      expect(new Date(persisted?.['slotStart'] as string).toISOString()).toBe(hourA);
      expect(persisted?.['groupSize']).toBe(8);
      expect(persisted?.['status']).toBe('confirmed');
    });

    it('refuses a second group for an hour that is taken', async () => {
      const result = await book({
        customerEmail: 'host-b@test.com',
        customerName: 'Host B',
      });

      expect(result.status).not.toBe(200);
      expect(JSON.stringify(result.error)).toMatch(/just booked/i);
    });

    it('lets another group book a different hour', async () => {
      const result = await book({
        customerEmail: 'host-c@test.com',
        customerName: 'Host C',
        slotStart: hourB,
        groupSize: 5,
      });
      expect(result.status).toBe(200);
    });

    it('refuses an hour the class does not offer', async () => {
      const result = await book({
        customerEmail: 'host-d@test.com',
        slotStart: new Date(base.getTime() + 30 * 60_000).toISOString(),
      });
      expect(result.status).not.toBe(200);
      expect(JSON.stringify(result.error)).toMatch(/no longer available/i);
    });

    it('refuses a booking with no hour, or a group over the largest size', async () => {
      const noHour = await book({ customerEmail: 'host-e@test.com', slotStart: undefined });
      expect(noHour.status).not.toBe(200);

      const tooBig = await book({
        customerEmail: 'host-f@test.com',
        slotStart: hourB,
        groupSize: 13,
      });
      expect(tooBig.status).not.toBe(200);
    });
  });

  describe('Private hours with different start times per date', () => {
    const PER_DATE_CLASS_ID = 'test-reg-private-hours-per-date';
    // Day 1 offers 15:00 and 16:30 UTC; day 2, a week later, only 19:00.
    const at = (offsetDays: number, hourUtc: number, minute = 0): string => {
      const d = new Date();
      d.setUTCDate(d.getUTCDate() + 7 + offsetDays);
      d.setUTCHours(hourUtc, minute, 0, 0);
      return d.toISOString();
    };
    const day1Early = at(0, 15);
    const day1Late = at(0, 16, 30);
    const day2Only = at(7, 19);
    const sessionsOf = (starts: string[]) => starts.map((dateTime) => ({ dateTime }));

    beforeAll(async () => {
      await setFirestoreDoc('classes', PER_DATE_CLASS_ID, {
        ...TEST_CLASS,
        name: 'Ornament Party Per Date Test',
        // A published class needs an instructor for updateClass to accept an edit.
        instructorId: 'test-per-date-instructor',
        format: 'privateHours',
        sessions: sessionsOf([day1Early, day1Late, day2Only]),
        durationMinutes: 60,
        capacity: 12,
        priceCents: 6000,
      });
    });

    const book = (overrides: Partial<CreateRegistrationRequest>) =>
      callFunction<CreateRegistrationRequest, CreateRegistrationResponse>({
        functionName: 'createRegistration',
        data: {
          classId: PER_DATE_CLASS_ID,
          customerEmail: 'per-date-host-a@test.com',
          customerName: 'Per Date Host A',
          quantity: 1,
          slotStart: day2Only,
          groupSize: 6,
          paymentNonce: 'cnon:card-nonce-ok',
          ...overrides,
        },
      });

    const updateSessions = (starts: string[]) =>
      callFunction<UpdateClassRequest, UpdateClassResponse>({
        functionName: 'classes/updateClass',
        data: {
          id: PER_DATE_CLASS_ID,
          sessions: starts.map((dateTime) => ({ dateTime: new Date(dateTime) })),
        },
        idToken: adminUser.idToken,
      });

    it('books the hour only the second date offers', async () => {
      const result = await book({});
      expect(result.status).toBe(200);

      const persisted = await getFirestoreDoc(
        'registrations',
        result.data?.registration.id as string
      );
      expect(new Date(persisted?.['slotStart'] as string).toISOString()).toBe(day2Only);
    });

    it("refuses the second date at a time only the first date offers", async () => {
      const result = await book({
        customerEmail: 'per-date-host-b@test.com',
        customerName: 'Per Date Host B',
        slotStart: at(7, 15),
      });
      expect(result.status).not.toBe(200);
      expect(JSON.stringify(result.error)).toMatch(/no longer available/i);
    });

    it("won't let an edit drop the booked hour on the second date", async () => {
      const result = await updateSessions([day1Early, day1Late]);
      expect(result.status).not.toBe(200);
      expect(JSON.stringify(result.error)).toMatch(/booked and can't be removed/i);
    });

    it("lets an edit drop an unbooked hour on the first date", async () => {
      const result = await updateSessions([day1Early, day2Only]);
      expect(result.status).toBe(200);

      const stored = await getFirestoreDoc('classes', PER_DATE_CLASS_ID);
      const starts = (stored?.['sessions'] as Array<{ dateTime: string }> | undefined)?.map((s) =>
        new Date(s.dateTime).toISOString()
      );
      expect(starts.sort()).toEqual([day1Early, day2Only].sort());
    });
  });
});

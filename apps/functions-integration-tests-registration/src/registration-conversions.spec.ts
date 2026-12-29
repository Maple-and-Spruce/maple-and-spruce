/**
 * Integration tests for the Meta Conversions API `Purchase` triggers, and the
 * GA4 Measurement Protocol `purchase` that `sendRegistrationConversion` sends
 * alongside it.
 *
 * Covers BOTH revenue lines:
 *   - `sendRegistrationConversion`  — `registrations/{id}` (craft classes)
 *   - `sendMusicTogetherConversion` — `musicTogetherRegistrations/{id}` (MT)
 *
 * Both are Firestore `onDocumentWritten` triggers in the maple-core codebase,
 * so we drive them by writing documents into the Firestore emulator and assert
 * on what lands at the Meta CAPI mock server (`META_CAPI_BASE_URL` is pointed
 * at it by tools/run-integration-tests.sh — we never talk to real Meta).
 *
 * What this locks in:
 *   - a confirmed, paid registration produces exactly one `Purchase`
 *   - `value` is DOLLARS (not cents) and `currency` is `USD`
 *   - PII is SHA-256 hashed, `_fbp`/`_fbc` pass through raw
 *   - `event_id` matches what the browser Pixel sends, so Meta dedups
 *   - an MT installment reports installment 1, not full tuition
 *   - a CAPI outage does NOT roll back or corrupt the registration
 */
import { createHash } from 'crypto';
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import {
  EMULATOR_CONFIG,
  callFunction,
  clearFirestoreEmulator,
  createTestUser,
  getFirestoreDoc,
  listFirestoreDocs,
  setFirestoreDoc,
  TRIGGER_WAIT_TIMEOUT_MS,
} from '@maple/firebase/integration-test-utils';

const META_MOCK_URL = EMULATOR_CONFIG.metaCapiMockServerUrl;
const GA4_MOCK_URL = EMULATOR_CONFIG.ga4MockServerUrl;
const MAILERLITE_MOCK_URL = EMULATOR_CONFIG.mailerLiteMockServerUrl;
// Must match what tools/run-integration-tests.sh writes to dist/apps/functions/.env
const MAILERLITE_SHOP_ID = 'test-shop';
// Must match what tools/run-integration-tests.sh writes to dist/apps/functions/.env
const META_PIXEL_ID = 'test-pixel-id';
// Music Together advertises from its own Meta ad account, so its conversions
// must land in its own pixel — never the Maple & Spruce one. Deliberately a
// different value from META_PIXEL_ID so the routing assertion has teeth.
const META_PIXEL_ID_MUSIC_TOGETHER = 'test-mt-pixel-id';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

interface CapiEvent {
  event_name: string;
  event_id?: string;
  event_source_url?: string;
  action_source?: string;
  user_data: Record<string, unknown>;
  custom_data?: Record<string, unknown>;
}

interface RecordedRequest {
  path: string;
  query: Record<string, string>;
  pixelId?: string;
  body?: { data?: CapiEvent[] };
}

async function resetMock(): Promise<void> {
  await fetch(`${META_MOCK_URL}/_mock/reset`, { method: 'POST' });
}

async function setMockFailure(status: number | null): Promise<void> {
  await fetch(`${META_MOCK_URL}/_mock/failure-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

async function recordedRequests(): Promise<RecordedRequest[]> {
  const res = await fetch(`${META_MOCK_URL}/_mock/requests`);
  const json = (await res.json()) as { requests: RecordedRequest[] };
  return json.requests.filter((r) => r.path.endsWith('/events'));
}

/**
 * Poll for `Purchase` events whose `content_ids` include `contentId`.
 *
 * Filtering by content id is essential, not cosmetic: sibling specs in this
 * suite (send-class-reminders, update-registration) also create confirmed
 * registrations, which fire the same trigger into the same shared mock server.
 * Every test below therefore uses its own unique class / section id.
 *
 * Firestore triggers are asynchronous, so a bare read right after the write
 * races the emulator's dispatch — hence the poll.
 */
async function waitForPurchases(
  contentId: string,
  count = 1,
  timeoutMs = TRIGGER_WAIT_TIMEOUT_MS,
): Promise<CapiEvent[]> {
  const deadline = Date.now() + timeoutMs;
  let events: CapiEvent[] = [];
  do {
    const requests = await recordedRequests();
    events = requests
      .flatMap((r) => r.body?.data ?? [])
      .filter(
        (e) =>
          e.event_name === 'Purchase' &&
          Array.isArray(e.custom_data?.['content_ids']) &&
          (e.custom_data?.['content_ids'] as unknown[] | undefined)?.includes(contentId),
      );
    if (events.length >= count) return events;
    await new Promise((resolve) => setTimeout(resolve, 400));
  } while (Date.now() < deadline);
  return events;
}

/** The recorded requests that carried a Purchase for `contentId`. */
async function purchaseRequestsFor(
  contentId: string,
): Promise<RecordedRequest[]> {
  const requests = await recordedRequests();
  return requests.filter((r) =>
    (r.body?.data ?? []).some(
      (e) =>
        e.event_name === 'Purchase' &&
        Array.isArray(e.custom_data?.['content_ids']) &&
        (e.custom_data?.['content_ids'] as unknown[] | undefined)?.includes(contentId),
    ),
  );
}

interface Ga4Body {
  client_id: string;
  events: Array<{ name: string; params: Record<string, unknown> }>;
}

interface Ga4Request {
  path: string;
  query: Record<string, string>;
  body?: Ga4Body;
}

/**
 * Poll the GA4 mock for `purchase` requests for `classId`. Filtering by item id
 * keeps this independent of sibling specs (and the Tally suite) that share the
 * same mock server.
 */
async function waitForGa4Purchases(
  classId: string,
  count = 1,
  timeoutMs = TRIGGER_WAIT_TIMEOUT_MS,
): Promise<Ga4Request[]> {
  const deadline = Date.now() + timeoutMs;
  let matches: Ga4Request[] = [];
  do {
    const res = await fetch(`${GA4_MOCK_URL}/_mock/requests`);
    const { requests } = (await res.json()) as { requests: Ga4Request[] };
    matches = requests.filter(
      (r) =>
        r.path.startsWith('/mp/collect') &&
        (r.body?.events ?? []).some(
          (e) =>
            e.name === 'purchase' &&
            Array.isArray(e.params['items']) &&
            (e.params['items'] as Array<{ item_id?: string }>).some(
              (i) => i.item_id === classId,
            ),
        ),
    );
    if (matches.length >= count) return matches;
    await new Promise((resolve) => setTimeout(resolve, 400));
  } while (Date.now() < deadline);
  return matches;
}

async function setGa4Failure(status: number | null): Promise<void> {
  await fetch(`${GA4_MOCK_URL}/_mock/failure-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

interface MailerLiteRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string | undefined>;
  body?: Record<string, unknown>;
}

interface MailerLiteState {
  requests: MailerLiteRequest[];
  orders: Record<string, { status: string; total_price: number }>;
}

async function mailerLiteState(): Promise<MailerLiteState> {
  const res = await fetch(`${MAILERLITE_MOCK_URL}/_mock/requests`);
  return (await res.json()) as MailerLiteState;
}

/**
 * Poll the MailerLite mock for order requests (POST or PUT) carrying
 * `confirmationNumber`. Keyed on the confirmation number, which each test
 * makes unique, so sibling specs firing the same trigger don't interfere.
 */
async function waitForMailerLiteOrderCalls(
  confirmationNumber: string,
  count = 1,
  timeoutMs = TRIGGER_WAIT_TIMEOUT_MS,
): Promise<MailerLiteRequest[]> {
  const deadline = Date.now() + timeoutMs;
  let matches: MailerLiteRequest[] = [];
  do {
    const { requests } = await mailerLiteState();
    matches = requests.filter(
      (r) =>
        (r.method === 'POST' &&
          r.path.endsWith('/orders') &&
          r.body?.['resource_id'] === confirmationNumber) ||
        (r.method === 'PUT' &&
          r.path.endsWith(`/orders/${confirmationNumber}`)),
    );
    if (matches.length >= count) return matches;
    await new Promise((resolve) => setTimeout(resolve, 400));
  } while (Date.now() < deadline);
  return matches;
}

async function setMailerLiteFailure(status: number | null): Promise<void> {
  await fetch(`${MAILERLITE_MOCK_URL}/_mock/failure-status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

/** Give the trigger time to (not) fire, for negative assertions. */
async function settle(ms = 4000): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

const now = new Date().toISOString();

function classRegistration(overrides: Record<string, unknown> = {}) {
  return {
    classId: 'conv-class-1',
    customerEmail: 'Buyer@Example.COM',
    customerName: 'Jane Doe',
    customerPhone: '304-555-0199',
    quantity: 2,
    pricePaidCents: 9540,
    subtotalCents: 9000,
    taxAmountCents: 540,
    taxRatePercent: 6,
    status: 'pending',
    source: 'web',
    confirmationNumber: 'MS-CONV01',
    fbp: 'fb.1.1700000000000.1111',
    fbc: 'fb.1.1700000000000.IwARclick',
    eventSourceUrl: 'https://example.com/classes/pottery',
    clientIp: '203.0.113.7',
    clientUserAgent: 'Mozilla/5.0 (iPhone)',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function mtRegistration(overrides: Record<string, unknown> = {}) {
  return {
    sectionId: 'conv-mt-section-1',
    email: 'Family@Example.COM',
    phone: '(304) 555-0288',
    adultFirstName: 'Sam',
    adultLastName: 'Rivera',
    parentNames: ['Sam Rivera'],
    children: [{ name: 'Kid', dob: now }],
    address: '1 Main St',
    paymentPlan: 'full',
    // Real MT pricing: $252 pay-in-full for one child.
    pricePaidCents: 25200,
    totalCommittedCents: 25200,
    scheduledChargeCount: 0,
    status: 'pending',
    fbp: 'fb.1.1700000000000.2222',
    fbc: 'fb.1.1700000000000.IwARmtclick',
    eventSourceUrl: 'https://example.com/music-together/fall',
    clientIp: '203.0.113.8',
    clientUserAgent: 'Mozilla/5.0 (Android)',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('Meta CAPI Purchase triggers', () => {
  beforeAll(async () => {
    await clearFirestoreEmulator();
  });

  beforeEach(async () => {
    await resetMock();
    await setMockFailure(null);
  });

  describe('sendRegistrationConversion (craft classes)', () => {
    it('sends one Purchase with dollar value, USD, and hashed PII on confirmation', async () => {
      const id = `conv-reg-${Date.now()}`;
      const classId = `conv-class-happy-${Date.now()}`;
      const doc = classRegistration({ classId });
      await setFirestoreDoc('registrations', id, doc);
      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
        squarePaymentId: 'sqpay-1',
      });

      const events = await waitForPurchases(classId);
      expect(events).toHaveLength(1);
      const event = events[0];

      // Dollars, NOT cents. 9540 cents must never be reported as 9540.
      expect(event.custom_data).toMatchObject({
        value: 95.4,
        currency: 'USD',
        content_ids: [classId],
        content_type: 'product',
        num_items: 2,
      });
      expect(event.action_source).toBe('website');
      expect(event.event_source_url).toBe(
        'https://example.com/classes/pottery',
      );

      // Email/name hashed (lowercased + trimmed); cookies + browser
      // context raw. No raw PII may leave the server.
      expect(event.user_data['em']).toEqual([sha256('buyer@example.com')]);
      // The privacy policy promises the phone number is never shared.
      expect(event.user_data).not.toHaveProperty('ph');
      expect(event.user_data['fn']).toEqual([sha256('jane')]);
      expect(event.user_data['ln']).toEqual([sha256('doe')]);
      expect(event.user_data['fbp']).toBe('fb.1.1700000000000.1111');
      expect(event.user_data['fbc']).toBe('fb.1.1700000000000.IwARclick');
      expect(event.user_data['client_ip_address']).toBe('203.0.113.7');
      expect(event.user_data['client_user_agent']).toBe('Mozilla/5.0 (iPhone)');
      expect(JSON.stringify(event.user_data)).not.toContain('Buyer@Example');
    });

    it('uses the confirmation number as event_id so the browser Pixel dedups', async () => {
      const id = `conv-reg-dedup-${Date.now()}`;
      const classId = `conv-class-dedup-${Date.now()}`;
      const doc = classRegistration({
        classId,
        confirmationNumber: 'MS-DEDUP9',
      });
      await setFirestoreDoc('registrations', id, doc);
      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
      });

      const [event] = await waitForPurchases(classId);
      // `buildPurchasePixelEvent` (apps/webflow-components/src/lib/
      // class-analytics.ts) sends this exact value as the Pixel's `eventID`.
      expect(event.event_id).toBe('MS-DEDUP9');
    });

    it('posts to the configured pixel with the access token in the query', async () => {
      const id = `conv-reg-url-${Date.now()}`;
      const classId = `conv-class-url-${Date.now()}`;
      const doc = classRegistration({ classId });
      await setFirestoreDoc('registrations', id, doc);
      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
      });
      await waitForPurchases(classId);

      const [request] = await purchaseRequestsFor(classId);
      expect(request.pixelId).toBe(META_PIXEL_ID);
      expect(request.query['access_token']).toBe('test-meta-token');
    });

    it('does not re-fire when an already-confirmed registration is edited', async () => {
      const id = `conv-reg-once-${Date.now()}`;
      const classId = `conv-class-once-${Date.now()}`;
      const doc = classRegistration({ classId });
      await setFirestoreDoc('registrations', id, doc);
      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
      });
      expect(await waitForPurchases(classId)).toHaveLength(1);

      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
        reminderSentAt: new Date().toISOString(),
      });
      await settle();

      expect(await waitForPurchases(classId, 2, 1000)).toHaveLength(1);
    });

    it('skips in-person POS sales (not ad-driven) and $0 registrations', async () => {
      const stamp = Date.now();
      const posClassId = `conv-class-pos-${stamp}`;
      const freeClassId = `conv-class-free-${stamp}`;
      await setFirestoreDoc(
        'registrations',
        `conv-reg-pos-${stamp}`,
        classRegistration({
          classId: posClassId,
          status: 'confirmed',
          source: 'pos',
        }),
      );
      await setFirestoreDoc(
        'registrations',
        `conv-reg-free-${stamp}`,
        classRegistration({
          classId: freeClassId,
          status: 'confirmed',
          pricePaidCents: 0,
        }),
      );
      await settle();

      expect(await waitForPurchases(posClassId, 1, 1000)).toHaveLength(0);
      expect(await waitForPurchases(freeClassId, 1, 1000)).toHaveLength(0);
    });

    // The critical guarantee: this is real money. Meta being down must not
    // touch the registration.
    it('leaves the registration confirmed when Meta returns 500', async () => {
      await setMockFailure(500);
      const id = `conv-reg-fail-${Date.now()}`;
      const classId = `conv-class-fail-${Date.now()}`;
      const doc = classRegistration({ classId });
      await setFirestoreDoc('registrations', id, doc);
      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
        squarePaymentId: 'sqpay-fail',
      });

      // The mock still records the attempt even while returning 500.
      const deadline = Date.now() + TRIGGER_WAIT_TIMEOUT_MS;
      let attempts: RecordedRequest[] = [];
      while (Date.now() < deadline && attempts.length === 0) {
        attempts = await purchaseRequestsFor(classId);
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      expect(attempts.length).toBeGreaterThan(0);

      await settle();
      const persisted = await getFirestoreDoc('registrations', id);
      expect(persisted).toMatchObject({
        status: 'confirmed',
        squarePaymentId: 'sqpay-fail',
        confirmationNumber: 'MS-CONV01',
      });
    });
  });

  describe('sendRegistrationConversion → GA4 purchase', () => {
    it('sends one GA4 purchase in dollars, joined to the buyer’s session', async () => {
      const id = `conv-ga4-${Date.now()}`;
      const classId = `conv-class-ga4-${Date.now()}`;
      const doc = classRegistration({
        classId,
        confirmationNumber: 'MS-GA4OK1',
        gaClientId: '1234567890.1700000000',
        gaSessionId: '1700000000',
      });
      await setFirestoreDoc('registrations', id, doc);
      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
      });

      const requests = await waitForGa4Purchases(classId);
      expect(requests).toHaveLength(1);
      const [request] = requests;
      // Same measurement id + secret the harness gives tallyLeadWebhook.
      expect(request.query['measurement_id']).toBe('G-TEST-MOCK');
      expect(request.query['api_secret']).toBe('test-ga4-secret');

      const body = request.body as Ga4Body;
      // The browser's own client id, so GA4 credits the session's channel.
      expect(body.client_id).toBe('1234567890.1700000000');
      expect(body.events[0].params).toMatchObject({
        transaction_id: 'MS-GA4OK1',
        currency: 'USD',
        value: 95.4, // dollars, not 9540
        session_id: 1700000000,
        items: [{ item_id: classId, quantity: 2, price: 47.7 }],
      });
      // GA4 gets no customer PII at all.
      // (page_location is the class page URL, which is fine.)
      expect(JSON.stringify(body)).not.toMatch(/buyer@|Jane|Doe|5550199/i);
    });

    it('still sends without browser ids, under a stable server client id', async () => {
      const id = `conv-ga4-anon-${Date.now()}`;
      const classId = `conv-class-ga4-anon-${Date.now()}`;
      const doc = classRegistration({
        classId,
        confirmationNumber: 'MS-GA4AN1',
      });
      await setFirestoreDoc('registrations', id, doc);
      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
      });

      const [request] = await waitForGa4Purchases(classId);
      expect(request.body?.client_id).toBe('server.MS-GA4AN1');
      expect(request.body?.events[0].params).not.toHaveProperty('session_id');
    });

    it('does not re-fire on later edits, or for POS sales', async () => {
      const stamp = Date.now();
      const classId = `conv-class-ga4-once-${stamp}`;
      const posClassId = `conv-class-ga4-pos-${stamp}`;
      const id = `conv-ga4-once-${stamp}`;
      const doc = classRegistration({ classId });
      await setFirestoreDoc('registrations', id, doc);
      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
      });
      expect(await waitForGa4Purchases(classId)).toHaveLength(1);

      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
        reminderSentAt: new Date().toISOString(),
      });
      await setFirestoreDoc(
        'registrations',
        `conv-ga4-pos-${stamp}`,
        classRegistration({
          classId: posClassId,
          status: 'confirmed',
          source: 'pos',
        }),
      );
      await settle();

      expect(await waitForGa4Purchases(classId, 2, 1000)).toHaveLength(1);
      expect(await waitForGa4Purchases(posClassId, 1, 1000)).toHaveLength(0);
    });

    // The two beacons are independent: GA4 being down must neither block the
    // Meta Purchase nor touch the registration.
    it('still sends the Meta Purchase and keeps the registration when GA4 returns 500', async () => {
      await setGa4Failure(500);
      try {
        const id = `conv-ga4-fail-${Date.now()}`;
        const classId = `conv-class-ga4-fail-${Date.now()}`;
        const doc = classRegistration({ classId });
        await setFirestoreDoc('registrations', id, doc);
        await setFirestoreDoc('registrations', id, {
          ...doc,
          status: 'confirmed',
          squarePaymentId: 'sqpay-ga4-fail',
        });

        expect(await waitForPurchases(classId)).toHaveLength(1);
        expect((await waitForGa4Purchases(classId)).length).toBeGreaterThan(0);

        await settle();
        expect(await getFirestoreDoc('registrations', id)).toMatchObject({
          status: 'confirmed',
          squarePaymentId: 'sqpay-ga4-fail',
        });
      } finally {
        await setGa4Failure(null);
      }
    });
  });

  describe('sendRegistrationConversion → mailing list opt-in', () => {
    async function signupsFor(email: string): Promise<MailerLiteRequest[]> {
      const { requests } = await mailerLiteState();
      return requests.filter(
        (r) => r.path === '/api/subscribers' && r.body?.['email'] === email,
      );
    }

    async function confirm(id: string, over: Record<string, unknown>) {
      const doc = classRegistration({ confirmationNumber: `MS-${id}`, ...over });
      await setFirestoreDoc('registrations', id, doc);
      await setFirestoreDoc('registrations', id, { ...doc, status: 'confirmed' });
    }

    it('adds only the buyer who ticked the box, to the attendees group', async () => {
      const stamp = Date.now();
      const yes = `yes-${stamp}@example.com`;
      const no = `no-${stamp}@example.com`;
      await confirm(`opt-no-${stamp}`, { customerEmail: no, marketingOptIn: false });
      await confirm(`opt-yes-${stamp}`, { customerEmail: yes, marketingOptIn: true });

      const deadline = Date.now() + TRIGGER_WAIT_TIMEOUT_MS;
      while (Date.now() < deadline && !(await signupsFor(yes)).length) {
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      const [signup] = await signupsFor(yes);
      expect(signup?.body).toMatchObject({
        groups: ['test-group'],
        resubscribe: false,
      });
      await waitForMailerLiteOrderCalls(`MS-opt-no-${stamp}`);
      expect(await signupsFor(no)).toHaveLength(0);
    });

    it('is signed up by the daily job after MailerLite was down', async () => {
      const stamp = Date.now();
      const email = `later-${stamp}@example.com`;
      const id = `opt-later-${stamp}`;
      const answer = async () =>
        (await getFirestoreDoc('registrations', id))?.['marketingOptInResult'];

      await setMailerLiteFailure(503);
      try {
        await confirm(id, {
          customerEmail: email,
          marketingOptIn: true,
          // A real timestamp, as checkout writes it: the job looks it up by date.
          createdAt: new Date(),
        });
        const deadline = Date.now() + TRIGGER_WAIT_TIMEOUT_MS;
        while (Date.now() < deadline && !(await signupsFor(email)).length) {
          await new Promise((resolve) => setTimeout(resolve, 400));
        }
        expect(await signupsFor(email)).toHaveLength(1);
        expect(await answer()).toBeUndefined();
      } finally {
        await setMailerLiteFailure(null);
      }

      const admin = await createTestUser(`opt-${stamp}@example.com`, 'test-password-1');
      await setFirestoreDoc('admins', admin.uid, { userId: admin.uid, email: admin.email });
      const run = await callFunction<
        Record<string, never>,
        { optInRetries: { added: number } }
      >({ functionName: 'triggerClassReminders', data: {}, idToken: admin.idToken });
      expect(run.status).toBe(200);
      expect(run.data?.optInRetries.added).toBeGreaterThanOrEqual(1);
      expect(await answer()).toBe('added');
    });
  });

  describe('sendRegistrationConversion → MailerLite order', () => {
    it('records one order in dollars, naming the class, without subscribing the buyer', async () => {
      const stamp = Date.now();
      const id = `conv-ml-${stamp}`;
      const classId = `conv-class-ml-${stamp}`;
      const confirmationNumber = `MS-ML${stamp}`;
      await setFirestoreDoc('classes', classId, {
        name: 'Beginner Wheel Throwing',
        webflowSlug: 'beginner-wheel-throwing-a1b2c',
        createdAt: now,
        updatedAt: now,
      });
      // The buyer was on another page (e.g. a different run, as a transferred
      // registration keeps). The product must still link this class's page.
      const doc = {
        ...classRegistration({ classId, confirmationNumber }),
        eventSourceUrl: 'https://example.com/classes/some-other-run',
      };
      await setFirestoreDoc('registrations', id, doc);
      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
      });

      const [orderCall] = await waitForMailerLiteOrderCalls(confirmationNumber);
      expect(orderCall.path).toBe(
        `/api/ecommerce/shops/${MAILERLITE_SHOP_ID}/orders`,
      );
      expect(orderCall.query).toHaveProperty('with_resource_id');
      expect(orderCall.headers['authorization']).toBe(
        'Bearer test-mailerlite-key',
      );
      expect(orderCall.body).toMatchObject({
        resource_id: confirmationNumber,
        status: 'complete',
        total_price: 95.4, // dollars, not 9540
        customer: {
          email: 'buyer@example.com',
          // The consent guarantee: an order never adds anyone to the list.
          create_subscriber: false,
        },
        cart: {
          items: [{ product_resource_id: classId, quantity: 2, price: 47.7 }],
        },
      });
      expect(orderCall.body?.['customer']).not.toHaveProperty(
        'accepts_marketing',
      );

      // The class was upserted as a product, by name and its own page, before
      // the order.
      const { requests } = await mailerLiteState();
      const productCall = requests.find(
        (r) =>
          r.path.endsWith('/products') && r.body?.['resource_id'] === classId,
      );
      expect(productCall?.body).toMatchObject({
        name: 'Beginner Wheel Throwing',
        price: 47.7,
        url: 'https://mapleandsprucefolkarts.com/classes/beginner-wheel-throwing-a1b2c',
        exclude_from_automations: true,
      });
      const orderIndex = requests.findIndex(
        (r) =>
          r.path.endsWith('/orders') &&
          r.body?.['resource_id'] === confirmationNumber,
      );
      expect(requests.indexOf(productCall as MailerLiteRequest)).toBeLessThan(
        orderIndex,
      );
    });

    it('updates the same order on a repeat confirmation instead of adding a second sale', async () => {
      const stamp = Date.now();
      const id = `conv-ml-repeat-${stamp}`;
      const confirmationNumber = `MS-MLR${stamp}`;
      const doc = classRegistration({
        classId: `conv-class-ml-repeat-${stamp}`,
        confirmationNumber,
      });
      await setFirestoreDoc('registrations', id, doc);
      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
      });
      await waitForMailerLiteOrderCalls(confirmationNumber);

      // Back to pending and confirmed again: the trigger fires a second time,
      // the same way a retried delivery would.
      await setFirestoreDoc('registrations', id, doc);
      await setFirestoreDoc('registrations', id, {
        ...doc,
        status: 'confirmed',
      });

      // POST, then a rejected POST, then the PUT that updates.
      const calls = await waitForMailerLiteOrderCalls(confirmationNumber, 3);
      expect(calls.map((c) => c.method)).toEqual(['POST', 'POST', 'PUT']);
      const { orders } = await mailerLiteState();
      const stored = Object.keys(orders).filter((k) =>
        k.endsWith(`/${confirmationNumber}`),
      );
      expect(stored).toHaveLength(1);
    });

    it('sends nothing for POS, free, or still-pending registrations', async () => {
      const stamp = Date.now();
      const cases = {
        pos: { status: 'confirmed', source: 'pos' },
        free: { status: 'confirmed', pricePaidCents: 0 },
        pending: { status: 'pending' },
      };
      for (const [label, overrides] of Object.entries(cases)) {
        await setFirestoreDoc(
          'registrations',
          `conv-ml-${label}-${stamp}`,
          classRegistration({
            classId: `conv-class-ml-${label}-${stamp}`,
            confirmationNumber: `MS-ML${label.toUpperCase()}${stamp}`,
            ...overrides,
          }),
        );
      }
      await settle();

      for (const label of Object.keys(cases)) {
        expect(
          await waitForMailerLiteOrderCalls(
            `MS-ML${label.toUpperCase()}${stamp}`,
            1,
            1000,
          ),
        ).toHaveLength(0);
      }
    });

    // MailerLite being down must not block Meta or GA4, or touch the
    // registration.
    it('still sends Meta and GA4 and keeps the registration when MailerLite returns 500', async () => {
      await setMailerLiteFailure(500);
      try {
        const stamp = Date.now();
        const id = `conv-ml-fail-${stamp}`;
        const classId = `conv-class-ml-fail-${stamp}`;
        const doc = classRegistration({
          classId,
          confirmationNumber: `MS-MLF${stamp}`,
        });
        await setFirestoreDoc('registrations', id, doc);
        await setFirestoreDoc('registrations', id, {
          ...doc,
          status: 'confirmed',
          squarePaymentId: 'sqpay-ml-fail',
        });

        expect(await waitForPurchases(classId)).toHaveLength(1);
        expect(await waitForGa4Purchases(classId)).toHaveLength(1);

        await settle();
        expect(await getFirestoreDoc('registrations', id)).toMatchObject({
          status: 'confirmed',
          squarePaymentId: 'sqpay-ml-fail',
        });
      } finally {
        await setMailerLiteFailure(null);
      }
    });
  });

  describe('sendMusicTogetherConversion (Music Together)', () => {
    it('sends a Purchase for a confirmed pay-in-full MT registration', async () => {
      const id = `conv-mt-${Date.now()}`;
      const sectionId = `conv-mt-section-full-${Date.now()}`;
      const doc = mtRegistration({ sectionId });
      await setFirestoreDoc('musicTogetherRegistrations', id, doc);
      await setFirestoreDoc('musicTogetherRegistrations', id, {
        ...doc,
        status: 'confirmed',
        squarePaymentId: 'mtpay-1',
      });

      const events = await waitForPurchases(sectionId);
      expect(events).toHaveLength(1);
      const event = events[0];

      expect(event.custom_data).toMatchObject({
        value: 252,
        currency: 'USD',
        content_ids: [sectionId],
        content_category: 'music_together',
        // One registration is one family enrollment regardless of child count.
        num_items: 1,
        payment_plan: 'full',
        // Pay-in-full: committed total and cash collected are the same.
        amount_paid_today: 252,
      });
      expect(event.event_id).toBe(`mt-${id}`);
      expect(event.user_data['em']).toEqual([sha256('family@example.com')]);
      // The privacy policy promises the phone number is never shared.
      expect(event.user_data).not.toHaveProperty('ph');
      expect(event.user_data['fbc']).toBe('fb.1.1700000000000.IwARmtclick');
      expect(event.user_data['client_ip_address']).toBe('203.0.113.8');
    });

    /**
     * Music Together runs on its own Meta ad account (`act_1309930134551145`)
     * with its own pixel. Routing MT purchases into the Maple & Spruce pixel
     * would train the craft-class campaigns on MT enrollments and make the
     * separate ad account pointless — so the destination is asserted, not just
     * the payload.
     */
    it('posts MT purchases to the Music Together pixel, not the Maple & Spruce one', async () => {
      const id = `conv-mt-pixel-${Date.now()}`;
      const sectionId = `conv-mt-section-pixel-${Date.now()}`;
      const doc = mtRegistration({ sectionId });
      await setFirestoreDoc('musicTogetherRegistrations', id, doc);
      await setFirestoreDoc('musicTogetherRegistrations', id, {
        ...doc,
        status: 'confirmed',
        squarePaymentId: 'mtpay-pixel',
      });
      await waitForPurchases(sectionId);

      const [request] = await purchaseRequestsFor(sectionId);
      expect(request.pixelId).toBe(META_PIXEL_ID_MUSIC_TOGETHER);
      expect(request.pixelId).not.toBe(META_PIXEL_ID);
      // One system-user token covers both pixels.
      expect(request.query['access_token']).toBe('test-meta-token');
    });

    /**
     * The `value` decision: report the family's FULL COMMITTED tuition, not the
     * cash collected today. Installment 2 is charged around Week 5, outside
     * Meta's 7-day click window, so it could never be attributed on its own —
     * reporting installment 1 only would permanently halve this cohort's
     * apparent value versus pay-in-full families committing the same total.
     */
    it('reports the FULL committed plan total for a 1-child installment family', async () => {
      const id = `conv-mt-inst-${Date.now()}`;
      const sectionId = `conv-mt-section-inst-${Date.now()}`;
      const doc = mtRegistration({
        sectionId,
        paymentPlan: 'installments',
        pricePaidCents: 13200,
        totalCommittedCents: 26400,
        scheduledChargeCount: 1,
      });
      await setFirestoreDoc('musicTogetherRegistrations', id, doc);
      await setFirestoreDoc('musicTogetherRegistrations', id, {
        ...doc,
        status: 'confirmed',
      });

      const [event] = await waitForPurchases(sectionId);
      expect(event.custom_data).toMatchObject({
        // 2 x $132 committed — note this EXCEEDS the $252 pay-in-full price,
        // because the installment plan carries a premium.
        value: 264,
        payment_plan: 'installments',
        scheduled_charge_count: 1,
        // Cash timing still legible in Events Manager.
        amount_paid_today: 132,
      });
    });

    // Sibling pricing has to survive into the reported value: 2 children on a
    // plan is 2 x $198 = $396 — neither a flat price nor 2x the 1-child total.
    it('reports the sibling-discounted total for a multi-child installment family', async () => {
      const id = `conv-mt-multi-${Date.now()}`;
      const sectionId = `conv-mt-section-multi-${Date.now()}`;
      const doc = mtRegistration({
        sectionId,
        children: [
          { name: 'Sky', dob: now },
          { name: 'River', dob: now },
        ],
        paymentPlan: 'installments',
        pricePaidCents: 19800,
        totalCommittedCents: 39600,
        scheduledChargeCount: 1,
      });
      await setFirestoreDoc('musicTogetherRegistrations', id, doc);
      await setFirestoreDoc('musicTogetherRegistrations', id, {
        ...doc,
        status: 'confirmed',
      });

      const [event] = await waitForPurchases(sectionId);
      expect(event.custom_data).toMatchObject({
        value: 396,
        amount_paid_today: 198,
        // Still ONE family enrollment, not one per child.
        num_items: 1,
      });
      // Not 2x the 1-child committed total ($528) — the 2nd child is 50% off.
      expect(event.custom_data?.['value']).not.toBe(528);
    });

    // Registrations reserved before `totalCommittedCents` shipped still convert.
    it('falls back to the charged amount when the committed total is absent', async () => {
      const id = `conv-mt-legacy-${Date.now()}`;
      const sectionId = `conv-mt-section-legacy-${Date.now()}`;
      const doc = mtRegistration({
        sectionId,
        paymentPlan: 'installments',
        pricePaidCents: 13200,
        scheduledChargeCount: 1,
      });
      delete (doc as Record<string, unknown>)['totalCommittedCents'];
      await setFirestoreDoc('musicTogetherRegistrations', id, doc);
      await setFirestoreDoc('musicTogetherRegistrations', id, {
        ...doc,
        status: 'confirmed',
      });

      const [event] = await waitForPurchases(sectionId);
      expect(event.custom_data).toMatchObject({ value: 132 });
    });

    it('does not fire for pending, cancelled, or $0 MT registrations', async () => {
      const base = Date.now();
      const pendingSection = `conv-mt-section-pending-${base}`;
      const cancelledSection = `conv-mt-section-cancelled-${base}`;
      const freeSection = `conv-mt-section-free-${base}`;
      await setFirestoreDoc(
        'musicTogetherRegistrations',
        `conv-mt-pending-${base}`,
        mtRegistration({ sectionId: pendingSection }),
      );
      await setFirestoreDoc(
        'musicTogetherRegistrations',
        `conv-mt-cancelled-${base}`,
        mtRegistration({ sectionId: cancelledSection, status: 'cancelled' }),
      );
      await setFirestoreDoc(
        'musicTogetherRegistrations',
        `conv-mt-free-${base}`,
        mtRegistration({
          sectionId: freeSection,
          status: 'confirmed',
          pricePaidCents: 0,
        }),
      );
      await settle();

      for (const sectionId of [pendingSection, cancelledSection, freeSection]) {
        expect(await waitForPurchases(sectionId, 1, 1000)).toHaveLength(0);
      }
    });

    it('leaves the MT registration confirmed when Meta returns 500', async () => {
      await setMockFailure(500);
      const id = `conv-mt-fail-${Date.now()}`;
      const doc = mtRegistration({
        sectionId: `conv-mt-section-fail-${Date.now()}`,
      });
      await setFirestoreDoc('musicTogetherRegistrations', id, doc);
      await setFirestoreDoc('musicTogetherRegistrations', id, {
        ...doc,
        status: 'confirmed',
        squarePaymentId: 'mtpay-fail',
      });

      await settle(6000);
      const persisted = await getFirestoreDoc('musicTogetherRegistrations', id);
      expect(persisted).toMatchObject({
        status: 'confirmed',
        squarePaymentId: 'mtpay-fail',
      });
    });
  });
});

/**
 * Staff email for a customer's note (#327). Rides on the same two triggers.
 * The emulator loads .env.dev, where ADMIN_ALERT_EMAIL is the +dev alias.
 */
describe('Staff note alerts on confirmation (#327)', () => {
  const STAFF_ALERT_INBOX = 'katie+dev@mapleandsprucefolkarts.com';

  async function noteAlerts(
    subjectPrefix: string,
    mention: string
  ): Promise<Array<{ to: string; message: { subject: string; text: string } }>> {
    const docs = await listFirestoreDocs('mail');
    return docs
      .map((d) => d.data as { to: string; message?: { subject: string; text: string } })
      .filter(
        (m): m is { to: string; message: { subject: string; text: string } } =>
          Boolean(
            m.message?.subject.startsWith(subjectPrefix) && m.message.text.includes(mention)
          )
      );
  }

  async function waitForNoteAlerts(
    subjectPrefix: string,
    mention: string,
    atLeast = 1,
    timeoutMs = TRIGGER_WAIT_TIMEOUT_MS
  ) {
    const deadline = Date.now() + timeoutMs;
    let found = await noteAlerts(subjectPrefix, mention);
    while (found.length < atLeast && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      found = await noteAlerts(subjectPrefix, mention);
    }
    return found;
  }

  it('emails staff once when a class registration with a note is confirmed', async () => {
    const id = `note-reg-${Date.now()}`;
    const doc = classRegistration({
      classId: `note-class-${Date.now()}`,
      notes: `Peanut allergy ${id}`,
    });
    await setFirestoreDoc('registrations', id, doc);
    await setFirestoreDoc('registrations', id, { ...doc, status: 'confirmed' });

    const alerts = await waitForNoteAlerts('Note on a registration: ', id);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].to).toBe(STAFF_ALERT_INBOX);
    expect(alerts[0].message.text).toContain(`roster?registration=${id}`);
    // The claim stamp is written, so a re-delivery cannot send again.
    await waitForStamp('registrations', id);

    // A later edit of the confirmed registration does not resend.
    await setFirestoreDoc('registrations', id, {
      ...doc,
      status: 'confirmed',
      customerName: 'Jane Q. Doe',
    });
    await settle(2000);
    expect(await noteAlerts('Note on a registration: ', id)).toHaveLength(1);
  });

  it('sends nothing for a confirmed registration without a note', async () => {
    const id = `plain-reg-${Date.now()}`;
    const doc = classRegistration({ classId: `plain-class-${Date.now()}`, notes: '  ' });
    await setFirestoreDoc('registrations', id, doc);
    await setFirestoreDoc('registrations', id, { ...doc, status: 'confirmed' });
    await settle(3000);
    const reg = await getFirestoreDoc('registrations', id);
    expect(reg?.['noteAlertSentAt']).toBeFalsy();
  });

  it('emails staff once about a Music Together family\'s accommodations', async () => {
    const id = `note-mt-${Date.now()}`;
    const doc = mtRegistration({ accommodations: `Uses a hearing aid ${id}` });
    await setFirestoreDoc('musicTogetherRegistrations', id, doc);
    await setFirestoreDoc('musicTogetherRegistrations', id, { ...doc, status: 'confirmed' });

    const alerts = await waitForNoteAlerts(
      'Accommodations on a Music Together registration: ',
      id
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0].to).toBe(STAFF_ALERT_INBOX);
    expect(alerts[0].message.text).toContain('Sam Rivera listed accommodations');
    await waitForStamp('musicTogetherRegistrations', id);
  });

  async function waitForStamp(collection: string, id: string): Promise<void> {
    const deadline = Date.now() + TRIGGER_WAIT_TIMEOUT_MS;
    let doc = await getFirestoreDoc(collection, id);
    while (!doc?.['noteAlertSentAt'] && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      doc = await getFirestoreDoc(collection, id);
    }
    expect(doc?.['noteAlertSentAt']).toBeTruthy();
  }
});

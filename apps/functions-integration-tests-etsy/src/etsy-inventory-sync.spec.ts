/**
 * Integration tests: Etsy, Square and the admin app's quantities stay in step
 * for a product linked to an Etsy listing.
 *
 * Runs the real chains across three codebases in the emulator:
 *
 *   In-person sale:  signed `inventory.count.updated` POST → `squareWebhook`
 *   (maple-square-webhook) sets the sold variant's quantity → the
 *   `syncProductInventoryToEtsy` trigger (maple-sync) reads the listing's
 *   inventory from the Etsy mock and PUTs it back with that quantity.
 *
 *   Etsy sale:  `pollEtsyOrders` (maple-sync) reads a receipt from the Etsy
 *   mock, records the sale and decrements the variant → the
 *   `syncEtsySaleToSquare` trigger (maple-square) sends Square an ADJUSTMENT
 *   for the sold variation, keyed by the sale id.
 *
 *   No echo:  Square's `inventory.count.updated` for that adjustment carries
 *   the number Firestore already holds; the webhook writes nothing and Etsy
 *   hears nothing more.
 *
 * The listing has two variants on purpose: the webhook used to match only a
 * product's first variation, so a sale of any other variant was dropped.
 *
 * Every person and piece here is invented.
 *
 * Requires the harness (`tools/run-integration-tests.sh etsy`): all codebases
 * loaded, Square mock on 9997(+offset), Etsy mock on 9998(+offset).
 */
import { createHmac } from 'crypto';
import {
  createTestUser,
  clearAuthEmulator,
  clearFirestoreEmulator,
  setFirestoreDoc,
  getFirestoreDoc,
  listFirestoreDocs,
  callFunction,
  EMULATOR_CONFIG,
  ADMIN_USER,
  TRIGGER_WAIT_TIMEOUT_MS,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import { makeListing } from '@maple/firebase/etsy-test-mock-server';
import {
  setMockListings,
  resetMock,
  getEtsyRequests,
  setMockReceipts,
  getMockInventory,
  getMockListing,
} from './helpers/etsy-mock-client';

const squareMockUrl = EMULATOR_CONFIG.squareMockServerUrl;

const WEBHOOK_URL = `${EMULATOR_CONFIG.functionsHost}/${EMULATOR_CONFIG.projectId}/${EMULATOR_CONFIG.region}/squareWebhook`;
// The function signs over its deployed URL, not the emulator's (see
// pos-sale-webhook.spec.ts for the full explanation).
const SIGNED_URL = `https://us-east4-${EMULATOR_CONFIG.projectId}.cloudfunctions.net/squareWebhook`;
// Must match SQUARE_WEBHOOK_SIGNATURE_KEY in tools/run-integration-tests.sh.
const SIGNATURE_KEY = 'mock-key';

const LISTING_ID = 7001;
const PRODUCT_ID = 'prod-hoops';
// makeListing derives Etsy product ids as listing_id * 10 + index.
const ETSY_PRODUCT_SMALL = LISTING_ID * 10;
const ETSY_PRODUCT_LARGE = LISTING_ID * 10 + 1;

/** A negative wait: long enough for a trigger that should NOT run to have run. */
const NO_ECHO_WAIT_MS = 8_000;

interface SquareRecordedRequest {
  method: string;
  path: string;
  body: Record<string, unknown>;
}

/** Sign a webhook body exactly the way the function's verifier does. */
function signWebhook(raw: string, secret: string): string {
  return createHmac('sha256', secret).update(SIGNED_URL + raw).digest('base64');
}

async function postInventoryWebhook(
  counts: Array<{ variation: string; quantity: number }>
): Promise<{ status: number; body: { action?: string; details?: string } }> {
  const body = {
    merchant_id: 'ML-TEST',
    type: 'inventory.count.updated',
    event_id: `evt-inv-${Date.now()}`,
    created_at: new Date().toISOString(),
    data: {
      type: 'inventory_counts',
      id: `inv-${Date.now()}`,
      object: {
        inventory_counts: counts.map((c) => ({
          catalog_object_id: c.variation,
          catalog_object_type: 'ITEM_VARIATION',
          state: 'IN_STOCK',
          location_id: 'LOC-TEST',
          quantity: String(c.quantity),
        })),
      },
    },
  };
  const raw = JSON.stringify(body);
  const signature = signWebhook(raw, SIGNATURE_KEY);
  const response = await fetch(WEBHOOK_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-square-hmacsha256-signature': signature,
    },
    body: raw,
  });
  return { status: response.status, body: await response.json() };
}

async function resetSquareMock(): Promise<void> {
  const res = await fetch(`${squareMockUrl}/_mock/reset`, { method: 'POST' });
  if (!res.ok) throw new Error(`Square mock reset failed: ${res.status}`);
}

async function getSquareInventoryChanges(): Promise<SquareRecordedRequest[]> {
  const res = await fetch(`${squareMockUrl}/_mock/requests`);
  const body = (await res.json()) as { requests: SquareRecordedRequest[] };
  return body.requests.filter((r) =>
    r.path.startsWith('/v2/inventory/changes/batch-create')
  );
}

async function waitFor<T>(
  read: () => Promise<T>,
  done: (value: T) => boolean,
  what: string
): Promise<T> {
  const deadline = Date.now() + TRIGGER_WAIT_TIMEOUT_MS;
  let last = await read();
  while (!done(last)) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${what}; last: ${JSON.stringify(last)}`);
    }
    await new Promise((r) => setTimeout(r, 500));
    last = await read();
  }
  return last;
}

async function variantQuantities(): Promise<Record<string, number>> {
  const doc = await getFirestoreDoc('products', PRODUCT_ID);
  const variants = (doc?.['variants'] ?? []) as Array<{ id: string; quantity: number }>;
  return Object.fromEntries(variants.map((v) => [v.id, v.quantity]));
}

async function etsyInventoryPuts() {
  return (await getEtsyRequests()).filter(
    (r) => r.method === 'PUT' && r.path === `/v3/application/listings/${LISTING_ID}/inventory`
  );
}

async function etsyOfferings(): Promise<Record<string, { quantity: number; is_enabled: boolean }>> {
  const inventory = await getMockInventory(LISTING_ID);
  return Object.fromEntries(
    inventory.products.map((p) => [p.sku, p.offerings[0]])
  );
}

describe('Etsy / Square / admin quantity sync', () => {
  let adminUser: TestUser;

  beforeAll(async () => {
    await clearAuthEmulator();
    adminUser = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  beforeEach(async () => {
    await clearFirestoreEmulator();
    await resetMock();
    await resetSquareMock();

    await setFirestoreDoc('admins', adminUser.uid, {
      userId: adminUser.uid,
      email: adminUser.email,
    });
    await setFirestoreDoc('_config', 'etsy-tokens', {
      accessToken: '11111.valid-access-token',
      refreshToken: '11111.valid-refresh',
      expiresAt: Date.now() + 3600000,
      shopId: '22222',
      userId: '11111',
    });
    await setFirestoreDoc('artists', 'artist-etsy', {
      name: 'Olive Thompson',
      email: 'olive@example.com',
      defaultCommissionRate: 0.3,
      status: 'active',
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
    });

    await setMockListings([
      makeListing({
        listing_id: LISTING_ID,
        title: 'Hoop earrings',
        productSkus: ['HOOP-S', 'HOOP-L'],
        quantity: 2,
      }),
    ]);

    // The doc as ProductRepository writes it, squareVariationIds included.
    await setFirestoreDoc('products', PRODUCT_ID, {
      artistId: 'artist-etsy',
      status: 'active',
      etsyListingId: String(LISTING_ID),
      squareItemId: 'SQITEM-HOOP',
      squareVariationId: 'SQVAR-HOOP-S',
      squareVariationIds: ['SQVAR-HOOP-S', 'SQVAR-HOOP-L'],
      squareLocationId: 'LOC-TEST',
      variants: [
        {
          id: 'var-s',
          label: 'Small',
          sku: 'HOOP-S',
          priceCents: 2500,
          quantity: 2,
          squareVariationId: 'SQVAR-HOOP-S',
          etsyProductId: ETSY_PRODUCT_SMALL,
        },
        {
          id: 'var-l',
          label: 'Large',
          sku: 'HOOP-L',
          priceCents: 2500,
          quantity: 2,
          squareVariationId: 'SQVAR-HOOP-L',
          etsyProductId: ETSY_PRODUCT_LARGE,
        },
      ],
      squareCache: { name: 'Hoop earrings', syncedAt: new Date('2026-12-01') },
      etsyCache: {
        title: 'Hoop earrings',
        taxonomyId: 68,
        state: 'active',
        syncedAt: new Date('2026-12-01'),
      },
      createdAt: new Date('2026-05-09'),
      updatedAt: new Date('2026-05-09'),
    });
  });

  it('an in-person sale of the second variant lowers that variant on Etsy only', async () => {
    const res = await postInventoryWebhook([{ variation: 'SQVAR-HOOP-L', quantity: 1 }]);
    expect(res.status).toBe(200);
    expect(res.body.action).toBe('updated');

    expect(await variantQuantities()).toEqual({ 'var-s': 2, 'var-l': 1 });

    const offerings = await waitFor(
      etsyOfferings,
      (o) => o['HOOP-L']?.quantity === 1,
      'the Etsy listing to show one Large left'
    );
    expect(offerings['HOOP-L']).toEqual(expect.objectContaining({ quantity: 1, is_enabled: true }));
    expect(offerings['HOOP-S']).toEqual(expect.objectContaining({ quantity: 2, is_enabled: true }));
    expect(await etsyInventoryPuts()).toHaveLength(1);
  });

  it('selling the last of every variant in the shop takes the listing off Etsy', async () => {
    const res = await postInventoryWebhook([
      { variation: 'SQVAR-HOOP-S', quantity: 0 },
      { variation: 'SQVAR-HOOP-L', quantity: 0 },
    ]);
    expect(res.status).toBe(200);

    const listing = await waitFor(
      () => getMockListing(LISTING_ID),
      (l) => l.state === 'inactive',
      'the Etsy listing to be deactivated'
    );
    expect(listing.state).toBe('inactive');

    const product = await waitFor(
      () => getFirestoreDoc('products', PRODUCT_ID),
      (d) => (d?.['etsyCache'] as { state?: string })?.state === 'inactive',
      'etsyCache.state to read inactive'
    );
    expect(product).toBeTruthy();
  });

  it('an Etsy receipt lowers the admin quantity and Square, and Square\'s echo goes no further', async () => {
    await setMockReceipts([
      {
        receipt_id: 880001,
        order_id: 990001,
        status: 'Paid',
        create_timestamp: Math.floor(Date.now() / 1000) - 60,
        transactions: [
          {
            transaction_id: 550001,
            listing_id: LISTING_ID,
            product_id: ETSY_PRODUCT_LARGE,
            quantity: 1,
            price: { amount: 2500, divisor: 100, currency_code: 'USD' },
            title: 'Hoop earrings',
            sku: 'HOOP-L',
          },
        ],
      },
    ]);

    const result = await callFunction<
      { forceFullSync?: boolean },
      { processed: number; skipped: number; errors: string[] }
    >({
      functionName: 'etsy/pollEtsyOrders',
      data: {},
      idToken: adminUser.idToken,
    });
    expect(result.status).toBe(200);
    expect(result.data).toEqual({ processed: 1, skipped: 0, errors: [] });

    // Admin quantity.
    expect(await variantQuantities()).toEqual({ 'var-s': 2, 'var-l': 1 });
    const sales = await listFirestoreDocs('sales');
    expect(sales).toHaveLength(1);
    expect(sales[0].data).toMatchObject({ source: 'etsy', variantId: 'var-l', quantitySold: 1 });

    // Square: one ADJUSTMENT for the Large variation, keyed by the sale.
    const changes = await waitFor(
      getSquareInventoryChanges,
      (r) => r.length > 0,
      'the Square inventory adjustment'
    );
    expect(changes).toHaveLength(1);
    expect(changes[0].body['idempotency_key']).toBe(`etsy-sale-${sales[0].id}`);
    const change = (changes[0].body['changes'] as Array<Record<string, unknown>>)[0];
    expect(change['type']).toBe('ADJUSTMENT');
    expect(change['adjustment']).toMatchObject({
      catalog_object_id: 'SQVAR-HOOP-L',
      quantity: '1',
      from_state: 'IN_STOCK',
      to_state: 'SOLD',
    });

    // The decrement also reaches the listing. Real Etsy has already taken the
    // piece off; the mock has not, so here it shows as one PUT.
    await waitFor(
      etsyOfferings,
      (o) => o['HOOP-L']?.quantity === 1,
      'the Etsy listing to match the admin quantity'
    );
    const putsBeforeEcho = (await etsyInventoryPuts()).length;
    const updatedAtBeforeEcho = (await getFirestoreDoc('products', PRODUCT_ID))?.['updatedAt'];

    // Square now reports the count our adjustment produced.
    const echo = await postInventoryWebhook([{ variation: 'SQVAR-HOOP-L', quantity: 1 }]);
    expect(echo.status).toBe(200);
    expect(echo.body.action).toBe('skipped');
    expect(echo.body.details).toMatch(/already 1/);

    await new Promise((r) => setTimeout(r, NO_ECHO_WAIT_MS));
    expect((await etsyInventoryPuts()).length).toBe(putsBeforeEcho);
    expect((await getFirestoreDoc('products', PRODUCT_ID))?.['updatedAt']).toEqual(
      updatedAtBeforeEcho
    );
    expect(await getSquareInventoryChanges()).toHaveLength(1);

    // Polling again records nothing twice and adjusts Square no further.
    const again = await callFunction<
      { forceFullSync?: boolean },
      { processed: number; skipped: number; errors: string[] }
    >({
      functionName: 'etsy/pollEtsyOrders',
      data: { forceFullSync: true },
      idToken: adminUser.idToken,
    });
    expect(again.data).toEqual({ processed: 0, skipped: 1, errors: [] });
    expect(await variantQuantities()).toEqual({ 'var-s': 2, 'var-l': 1 });
  });
});

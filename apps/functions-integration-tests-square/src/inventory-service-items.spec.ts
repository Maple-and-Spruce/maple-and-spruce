/**
 * Service items rung up at the register are not shop stock.
 *
 * Lessons are set up in Square as appointment services so they are quick to
 * ring up. The contract:
 *
 * - the catalog sync never turns a Square service item into a shop draft,
 *   while a goods item next to it still comes in;
 * - a product marked a service (`kind: 'service'`) is given no register code,
 *   is not counted as waiting for an artist's letter, and cannot be made
 *   sellable;
 * - marking it is a portal-only write, undone by marking it stock again.
 */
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
import type {
  AssignRegisterCodesRequest,
  AssignRegisterCodesResponse,
  CreateProductRequest,
  CreateProductResponse,
  MakeProductSellableRequest,
  MakeProductSellableResponse,
  UpdateProductRequest,
  UpdateProductResponse,
} from '@maple/ts/firebase/api-types';

const SQUARE_MOCK = EMULATOR_CONFIG.squareMockServerUrl;

/** Puts items straight into the mock catalog, as if made in the Square Dashboard. */
async function seedSquareItems(
  items: Array<{ id: string; name: string; productType: string; priceCents: number }>
): Promise<void> {
  const res = await fetch(`${SQUARE_MOCK}/v2/catalog/batch-upsert`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      idempotency_key: `seed-${Date.now()}`,
      batches: [
        {
          objects: items.map((item) => ({
            type: 'ITEM',
            id: item.id,
            item_data: {
              name: item.name,
              product_type: item.productType,
              variations: [
                {
                  type: 'ITEM_VARIATION',
                  id: `${item.id}-VAR`,
                  item_variation_data: {
                    item_id: item.id,
                    name: 'Regular',
                    pricing_type: 'FIXED_PRICING',
                    price_money: { amount: item.priceCents, currency: 'USD' },
                  },
                },
              ],
            },
          })),
        },
      ],
    }),
  });
  expect(res.status).toBe(200);
}

async function productsBySquareItemId(): Promise<Map<string, Record<string, unknown>>> {
  const docs = await listFirestoreDocs('products');
  return new Map(
    docs.map((d) => [d.data['squareItemId'] as string, { id: d.id, ...d.data }])
  );
}

/** Polls until the sync worker records a finished run, up to the trigger deadline. */
async function waitForCatalogSync(): Promise<string | undefined> {
  const deadline = Date.now() + TRIGGER_WAIT_TIMEOUT_MS;
  for (;;) {
    const doc = await getFirestoreDoc('catalogSyncRequests', 'pending');
    const result = doc?.['lastResult'] as string | undefined;
    if (result && doc?.['running'] === false) return result;
    if (Date.now() >= deadline) return undefined;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
}

describe('Service items are not shop stock', () => {
  let adminUser: TestUser;

  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();

    adminUser = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    await setFirestoreDoc('admins', adminUser.uid, {
      userId: adminUser.uid,
      email: adminUser.email,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await fetch(`${SQUARE_MOCK}/_mock/reset`, { method: 'POST' });
  }, 30000);

  const call = <Req, Res>(route: string, data: Req) =>
    callFunction<Req, Res>({
      functionName: `productCatalog/${route}`,
      data,
      idToken: adminUser.idToken,
    });

  it('the catalog sync skips a Square service item and imports the goods beside it', async () => {
    await seedSquareItems([
      { id: 'SQ-LESSON', name: 'Test lesson (1 hour)', productType: 'APPOINTMENTS_SERVICE', priceCents: 4000 },
      { id: 'SQ-OLD-SERVICE', name: 'Test repair', productType: 'LEGACY_SQUARE_ONLINE_SERVICE', priceCents: 1500 },
      { id: 'SQ-GOODS', name: 'Test candle', productType: 'REGULAR', priceCents: 1800 },
    ]);

    // What the Square webhook does on catalog.version.updated.
    await setFirestoreDoc('catalogSyncRequests', 'pending', {
      requestedAt: new Date(),
      running: false,
    });

    const result = await waitForCatalogSync();
    expect(result).toContain('created 1');

    const products = await productsBySquareItemId();
    expect(products.has('SQ-GOODS')).toBe(true);
    expect(products.get('SQ-GOODS')?.['status']).toBe('draft');
    expect(products.has('SQ-LESSON')).toBe(false);
    expect(products.has('SQ-OLD-SERVICE')).toBe(false);
  }, 120_000);

  it('a product marked a service gets no register code and cannot be made sellable', async () => {
    await setFirestoreDoc('artists', 'artist-letter-s', {
      name: 'Test Artist S',
      email: 'artist-s@example.com',
      status: 'active',
      defaultCommissionRate: 0.3,
      codeLetter: 'S',
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Already in Square with no code and an artist with no letter yet: what
    // `assignRegisterCodes` used to count under "needs a letter".
    await setFirestoreDoc('artists', 'artist-no-letter', {
      name: 'Test Artist Without Letter',
      email: 'artist-none@example.com',
      status: 'active',
      defaultCommissionRate: 0.3,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const created = await call<CreateProductRequest, CreateProductResponse>('createProduct', {
      artistId: 'artist-no-letter',
      status: 'active',
      name: 'Test lesson in stock',
      priceCents: 4000,
      quantity: 1,
    });
    expect(created.error).toBeUndefined();
    const lesson = created.data!.product;

    const before = await call<AssignRegisterCodesRequest, AssignRegisterCodesResponse>(
      'assignRegisterCodes',
      { dryRun: true }
    );
    expect(before.data!.needsLetter).toContainEqual(
      expect.objectContaining({ artistId: 'artist-no-letter', productCount: 1 })
    );

    const marked = await call<UpdateProductRequest, UpdateProductResponse>('updateProduct', {
      id: lesson.id,
      kind: 'service',
    });
    expect(marked.error).toBeUndefined();
    expect(marked.data!.product.kind).toBe('service');
    expect((await getFirestoreDoc('products', lesson.id))?.['kind']).toBe('service');

    // A letter now would code it; as a service it is left alone, before and after.
    const after = await call<AssignRegisterCodesRequest, AssignRegisterCodesResponse>(
      'assignRegisterCodes',
      { dryRun: true }
    );
    expect(after.data!.needsLetter.some((n) => n.artistId === 'artist-no-letter')).toBe(false);
    expect(after.data!.assigned.some((a) => a.productId === lesson.id)).toBe(false);

    // A complete draft marked a service is refused by Make sellable, which
    // the bulk action shares its checks with.
    const draft = await call<CreateProductRequest, CreateProductResponse>('createProduct', {
      artistId: 'artist-letter-s',
      status: 'draft',
      kind: 'service',
      name: 'Test lesson draft',
      priceCents: 4000,
      quantity: 1,
    });
    expect(draft.error).toBeUndefined();
    const sold = await call<MakeProductSellableRequest, MakeProductSellableResponse>(
      'makeProductSellable',
      { id: draft.data!.product.id }
    );
    expect(sold.status).not.toBe(200);
    expect(JSON.stringify(sold.error)).toContain('Shop stock, not a service');

    // And it goes back to stock.
    const unmarked = await call<UpdateProductRequest, UpdateProductResponse>('updateProduct', {
      id: lesson.id,
      kind: 'stock',
    });
    expect(unmarked.error).toBeUndefined();
    expect(unmarked.data!.product.kind).toBe('stock');
  });
});

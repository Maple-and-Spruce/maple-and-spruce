/**
 * Inventory import (#382), end to end.
 *
 * The contract: `products/importProducts` creates drafts only, and nothing
 * reaches Square; importing the same rows again creates nothing; a split
 * carries the quantity across; and `productCatalog/makeProductsSellable`
 * puts every complete, hand-counted draft in Square with its own register
 * code, leaving drafts with a gap or an estimated count where they are.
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
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import type { ImportProductInput } from '@maple/ts/domain';
import type {
  ImportProductsRequest,
  ImportProductsResponse,
  MakeProductsSellableRequest,
  MakeProductsSellableResponse,
  SplitProductRequest,
  SplitProductResponse,
} from '@maple/ts/firebase/api-types';

const SQUARE_MOCK = EMULATOR_CONFIG.squareMockServerUrl;
const CODE_R = /^R[2-9A-HJ-NP-Z]{2}$/;

interface Recorded {
  method: string;
  path: string;
}

/** Square writes since the last reset: anything that is not a read. */
async function squareWrites(): Promise<Recorded[]> {
  const body = (await (await fetch(`${SQUARE_MOCK}/_mock/requests`)).json()) as {
    requests: Recorded[];
  };
  return body.requests.filter(
    (r) =>
      r.method !== 'GET' &&
      !r.path.startsWith('/v2/catalog/search') &&
      !r.path.startsWith('/v2/catalog/batch-retrieve') &&
      !r.path.startsWith('/v2/inventory/batch-retrieve')
  );
}

interface WireItem {
  item_data: {
    name: string;
    variations: Array<{ item_variation_data: { sku: string } }>;
  };
}

async function squareItem(itemId: string): Promise<WireItem> {
  const res = await fetch(`${SQUARE_MOCK}/_mock/catalog/${itemId}`);
  expect(res.status).toBe(200);
  return ((await res.json()) as { object: WireItem }).object;
}

const row = (over: Partial<ImportProductInput> & Pick<ImportProductInput, 'importKey' | 'name'>): ImportProductInput => ({
  artistId: 'artist-import',
  priceCents: 1800,
  quantity: 1,
  countVerified: true,
  listingMode: 'individual',
  ...over,
});

describe('Inventory import', () => {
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
    await setFirestoreDoc('artists', 'artist-import', {
      name: 'Test Artist Import',
      email: 'artist-import@example.com',
      status: 'active',
      defaultCommissionRate: 0.3,
      codeLetter: 'R',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await fetch(`${SQUARE_MOCK}/_mock/reset`, { method: 'POST' });
  }, 30000);

  const call = <Req, Res>(functionName: string, data: Req) =>
    callFunction<Req, Res>({ functionName, data, idToken: adminUser.idToken });

  const importProducts = (products: ImportProductInput[]) =>
    call<ImportProductsRequest, ImportProductsResponse>('products/importProducts', { products });
  const split = (data: SplitProductRequest) =>
    call<SplitProductRequest, SplitProductResponse>('products/splitProduct', data);
  const sellAll = (dryRun: boolean) =>
    call<MakeProductsSellableRequest, MakeProductsSellableResponse>(
      'productCatalog/makeProductsSellable',
      { dryRun }
    );

  const file: ImportProductInput[] = [
    row({ importKey: 'shelf-a/1', name: 'Bar necklace' }),
    row({ importKey: 'shelf-a/2', name: 'Stone rings', quantity: 9, listingMode: 'grouped' }),
    // An estimated count: imported, but not sold until counted by hand.
    row({ importKey: 'shelf-a/3', name: 'Felt mice', quantity: 12, countVerified: false, listingMode: 'grouped' }),
    // A guessed maker: no artist yet, so it cannot be sold.
    row({ importKey: 'shelf-a/4', name: 'Felt fox', artistId: '', notes: 'Maker guess: someone (confirm, then choose the artist)' }),
  ];

  let ringsId = '';

  it('imports every row as a draft, and writes nothing to Square', async () => {
    const res = await importProducts(file);
    expect(res.error).toBeUndefined();
    expect(res.data!.created).toHaveLength(4);
    expect(res.data!.invalid).toEqual([]);

    for (const p of res.data!.created) {
      expect(p.status).toBe('draft');
      expect(p.squareItemId).toBe('');
      const stored = await getFirestoreDoc('products', p.id);
      expect(stored?.['importKey']).toBe(p.importKey);
    }
    ringsId = res.data!.created.find((p) => p.importKey === 'shelf-a/2')!.id;

    expect(await squareWrites()).toEqual([]);
  });

  it('creates nothing when the same rows are imported again', async () => {
    const res = await importProducts(file);
    expect(res.error).toBeUndefined();
    expect(res.data!.created).toEqual([]);
    expect([...res.data!.skipped].sort()).toEqual(file.map((r) => r.importKey).sort());
  });

  it('splits a draft, carrying the quantity across', async () => {
    const res = await split({
      id: ringsId,
      parts: [
        { name: 'Labradorite ring', quantity: 4, materials: ['labradorite'] },
        { name: 'Moonstone ring', quantity: 1, priceCents: 5000 },
      ],
    });
    expect(res.error).toBeUndefined();
    expect(res.data!.created).toHaveLength(2);
    expect(res.data!.remaining?.variants[0].quantity).toBe(4);

    const moon = res.data!.created.find((p) => p.squareCache.name === 'Moonstone ring')!;
    expect(moon.variants[0]).toMatchObject({ quantity: 1, priceCents: 5000 });
    expect(moon.listingMode).toBe('individual');
    // Split parts keep the import key, so re-importing still skips the row.
    expect(moon.importKey).toBe('shelf-a/2');
    expect(await squareWrites()).toEqual([]);
  });

  it('lists the ready drafts on a dry run without touching Square', async () => {
    const res = await sellAll(true);
    expect(res.error).toBeUndefined();
    expect(res.data!.sold.map((s) => s.name).sort()).toEqual([
      'Bar necklace',
      'Labradorite ring',
      'Moonstone ring',
      'Stone rings',
    ]);
    expect(await squareWrites()).toEqual([]);
  });

  it('puts the ready drafts in Square, each with its own register code', async () => {
    const res = await sellAll(false);
    expect(res.error).toBeUndefined();
    expect(res.data!.failed).toEqual([]);
    expect(res.data!.sold).toHaveLength(4);

    const codes: string[] = [];
    for (const { productId, name } of res.data!.sold) {
      const stored = await getFirestoreDoc('products', productId);
      expect(stored?.['status']).toBe('active');
      const itemId = stored?.['squareItemId'] as string;
      expect(itemId).toBeTruthy();
      const item = await squareItem(itemId);
      expect(item.item_data.name).toBe(name);
      const sku = item.item_data.variations[0].item_variation_data.sku;
      expect(sku).toMatch(CODE_R);
      codes.push(sku);
    }
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('leaves the estimated count and the guessed maker as drafts', async () => {
    const again = await sellAll(true);
    expect(again.data!.sold).toEqual([]);

    const imported = await importProducts(file);
    expect(imported.data!.created).toEqual([]);
  });
});

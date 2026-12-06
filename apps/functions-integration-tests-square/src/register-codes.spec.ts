/**
 * Register codes (#381), as the register sees them.
 *
 * The contract: a product that goes on sale for an artist with a register
 * letter gets a three-character code as its Square SKU, which is what the
 * register search finds; stock already in Square gets its codes from
 * `productCatalog/assignRegisterCodes`; and no code is ever handed out or
 * accepted twice, ignoring case, whether the other item is in Firestore or
 * only in Square.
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
const CODE_L = /^L[2-9A-HJ-NP-Z]{2}$/;

interface WireItem {
  item_data: {
    variations: Array<{ id: string; item_variation_data: { sku: string } }>;
  };
}

async function squareSkus(itemId: string): Promise<string[]> {
  const res = await fetch(`${SQUARE_MOCK}/_mock/catalog/${itemId}`);
  expect(res.status).toBe(200);
  const { object } = (await res.json()) as { object: WireItem };
  return object.item_data.variations.map((v) => v.item_variation_data.sku);
}

function storedSkus(doc: Record<string, unknown> | null | undefined): string[] {
  return ((doc?.['variants'] as Array<{ sku: string }>) ?? []).map((v) => v.sku);
}

async function seedArtist(id: string, codeLetter?: string): Promise<void> {
  await setFirestoreDoc('artists', id, {
    name: `Test Artist ${id}`,
    email: `${id}@example.com`,
    status: 'active',
    defaultCommissionRate: 0.3,
    ...(codeLetter ? { codeLetter } : {}),
    createdAt: new Date(),
    updatedAt: new Date(),
  });
}

describe('Register codes', () => {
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

  const createProduct = (data: CreateProductRequest) =>
    call<CreateProductRequest, CreateProductResponse>('createProduct', data);
  const makeSellable = (data: MakeProductSellableRequest) =>
    call<MakeProductSellableRequest, MakeProductSellableResponse>('makeProductSellable', data);
  const updateProduct = (data: UpdateProductRequest) =>
    call<UpdateProductRequest, UpdateProductResponse>('updateProduct', data);
  const assignCodes = (data: AssignRegisterCodesRequest) =>
    call<AssignRegisterCodesRequest, AssignRegisterCodesResponse>('assignRegisterCodes', data);

  it("makes a draft sellable with codes from its artist's letter, in Square and Firestore", async () => {
    await seedArtist('artist-letter-l', 'L');
    const created = await createProduct({
      artistId: 'artist-letter-l',
      status: 'draft',
      name: 'Crochet pumpkin',
      variants: [
        { label: 'Small', priceCents: 500, quantity: 20 },
        { label: 'Medium', priceCents: 700, quantity: 10 },
      ],
      variantProperties: ['Size'],
    });
    expect(created.error).toBeUndefined();

    const sold = await makeSellable({ id: created.data!.product.id });
    expect(sold.error).toBeUndefined();
    const product = sold.data!.product;

    const inSquare = await squareSkus(product.squareItemId);
    expect(inSquare).toHaveLength(2);
    for (const sku of inSquare) expect(sku).toMatch(CODE_L);
    expect(new Set(inSquare).size).toBe(2);

    const stored = await getFirestoreDoc('products', product.id);
    expect(storedSkus(stored).sort()).toEqual([...inSquare].sort());
  });

  it('codes stock already in Square once its artist is given a letter', async () => {
    await seedArtist('artist-letter-m');
    const created = await createProduct({
      artistId: 'artist-letter-m',
      status: 'active',
      name: 'Crochet cat toy',
      priceCents: 500,
      quantity: 5,
    });
    expect(created.error).toBeUndefined();
    const product = created.data!.product;
    // No letter yet: the old opaque SKU.
    expect((await squareSkus(product.squareItemId))[0]).toMatch(/^prd_/);

    const before = await assignCodes({ dryRun: true });
    expect(before.data!.needsLetter).toEqual([
      expect.objectContaining({ artistId: 'artist-letter-m', productCount: 1 }),
    ]);

    await seedArtist('artist-letter-m', 'M');

    const preview = await assignCodes({ dryRun: true });
    expect(preview.data!.assigned).toEqual([
      expect.objectContaining({ productId: product.id, variantCount: 1, codes: [] }),
    ]);
    // A dry run changes nothing.
    expect((await squareSkus(product.squareItemId))[0]).toMatch(/^prd_/);

    const done = await assignCodes({});
    expect(done.error).toBeUndefined();
    const [code] = done.data!.assigned.find((a) => a.productId === product.id)!.codes;
    expect(code).toMatch(/^M[2-9A-HJ-NP-Z]{2}$/);
    expect(await squareSkus(product.squareItemId)).toEqual([code]);
    expect(storedSkus(await getFirestoreDoc('products', product.id))).toEqual([code]);

    // Nothing left to do the second time.
    const again = await assignCodes({ dryRun: true });
    expect(again.data!.assigned.some((a) => a.productId === product.id)).toBe(false);
  });

  it('refuses a typed code another product has, ignoring case, and stores a free one upper-cased', async () => {
    await seedArtist('artist-letter-l', 'L');
    const first = await createProduct({
      artistId: 'artist-letter-l',
      status: 'active',
      name: 'Bar necklace',
      variants: [{ label: 'Regular', priceCents: 2000, quantity: 3, sku: 'LQ7' }],
    });
    expect(first.error).toBeUndefined();
    const second = await createProduct({
      artistId: 'artist-letter-l',
      status: 'active',
      name: 'Wire ring',
      priceCents: 1000,
      quantity: 2,
    });
    expect(second.error).toBeUndefined();
    const ring = second.data!.product;

    const clash = await updateProduct({
      id: ring.id,
      variants: [{ label: 'Regular', priceCents: 1000, quantity: 2, sku: 'lq7' }],
    });
    expect(clash.status).not.toBe(200);
    expect(JSON.stringify(clash.error)).toContain('Already in use on another item: LQ7');

    const ok = await updateProduct({
      id: ring.id,
      variants: [{ label: 'Regular', priceCents: 1000, quantity: 2, sku: 'lw9' }],
    });
    expect(ok.error).toBeUndefined();
    expect(await squareSkus(ring.squareItemId)).toEqual(['LW9']);
    expect(storedSkus(await getFirestoreDoc('products', ring.id))).toEqual(['LW9']);
  });
});

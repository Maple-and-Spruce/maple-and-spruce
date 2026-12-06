/**
 * Drafts stay out of Square until they are made sellable (#380).
 *
 * The contract, as the register sees it: a draft saved in the portal creates
 * nothing in Square, so it cannot be rung up; editing it writes nothing to
 * Square; `productCatalog/makeProductSellable` creates the Square item with
 * its price and stock, and from then on the product is active and sold like
 * any other. A draft that is still missing what a sale needs is refused
 * before anything reaches Square.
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
  CreateProductRequest,
  CreateProductResponse,
  MakeProductSellableRequest,
  MakeProductSellableResponse,
  RemoveProductPhotoRequest,
  RemoveProductPhotoResponse,
  UpdateProductRequest,
  UpdateProductResponse,
  UploadProductPhotoRequest,
  UploadProductPhotoResponse,
} from '@maple/ts/firebase/api-types';

// A one-pixel PNG.
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

const SQUARE_MOCK = EMULATOR_CONFIG.squareMockServerUrl;

interface RecordedRequest {
  path: string;
  method?: string;
  body: unknown;
}

/** The calls our functions made to Square since the last reset. */
async function squareCalls(): Promise<RecordedRequest[]> {
  const res = await fetch(`${SQUARE_MOCK}/_mock/requests`);
  expect(res.status).toBe(200);
  const { requests = [] } = (await res.json()) as { requests?: RecordedRequest[] };
  return requests.filter(
    (r) => r.path.startsWith('/v2/catalog') || r.path.startsWith('/v2/inventory'),
  );
}

interface WireItem {
  id: string;
  item_data: {
    name: string;
    variations: Array<{
      id: string;
      item_variation_data: { name: string; price_money: { amount: number } };
    }>;
  };
}

async function squareItem(id: string): Promise<WireItem> {
  const res = await fetch(`${SQUARE_MOCK}/_mock/catalog/${id}`);
  expect(res.status).toBe(200);
  return ((await res.json()) as { object: WireItem }).object;
}

/** Quantities set in Square, by variation id. */
async function stockSet(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const req of await squareCalls()) {
    if (!req.path.startsWith('/v2/inventory/changes/batch-create')) continue;
    const changes =
      ((req.body as Record<string, unknown>)['changes'] as Array<{
        physical_count?: { catalog_object_id: string; quantity: string };
      }>) ?? [];
    for (const c of changes) {
      if (c.physical_count) {
        out.set(c.physical_count.catalog_object_id, c.physical_count.quantity);
      }
    }
  }
  return out;
}

describe('Drafts stay out of Square until made sellable', () => {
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
    await setFirestoreDoc('artists', 'artist-int-1', {
      name: 'Test Artist Drafts',
      status: 'active',
      defaultCommissionRate: 0.3,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    // Added with a name only: no email, no split agreed yet.
    await setFirestoreDoc('artists', 'artist-no-split', {
      name: 'Test Artist No Split',
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }, 30000);

  beforeEach(async () => {
    await fetch(`${SQUARE_MOCK}/_mock/reset`, { method: 'POST' });
  });

  const createProduct = (data: CreateProductRequest) =>
    callFunction<CreateProductRequest, CreateProductResponse>({
      functionName: 'productCatalog/createProduct',
      data,
      idToken: adminUser.idToken,
    });

  const updateProduct = (data: UpdateProductRequest) =>
    callFunction<UpdateProductRequest, UpdateProductResponse>({
      functionName: 'productCatalog/updateProduct',
      data,
      idToken: adminUser.idToken,
    });

  const makeSellable = (data: MakeProductSellableRequest) =>
    callFunction<MakeProductSellableRequest, MakeProductSellableResponse>({
      functionName: 'productCatalog/makeProductSellable',
      data,
      idToken: adminUser.idToken,
    });

  const uploadPhoto = (data: UploadProductPhotoRequest) =>
    callFunction<UploadProductPhotoRequest, UploadProductPhotoResponse>({
      functionName: 'productCatalog/uploadProductPhoto',
      data,
      idToken: adminUser.idToken,
    });

  const removePhoto = (data: RemoveProductPhotoRequest) =>
    callFunction<RemoveProductPhotoRequest, RemoveProductPhotoResponse>({
      functionName: 'productCatalog/removeProductPhoto',
      data,
      idToken: adminUser.idToken,
    });

  const imageUploads = async () =>
    (await squareCalls()).filter((r) => r.path.startsWith('/v2/catalog/images'));

  it("keeps a draft's identification photo out of Square until it is sellable, then makes it Square's image", async () => {
    const created = await createProduct({
      artistId: 'artist-int-1',
      status: 'draft',
      name: 'Leaf mug',
      priceCents: 4000,
      quantity: 1,
      countVerified: true,
    });
    const draftId = created.data!.product.id;

    const uploaded = await uploadPhoto({
      productId: draftId,
      kind: 'identification',
      imageBase64: PNG,
      contentType: 'image/png',
      source: 'walkthrough',
    });
    expect(uploaded.error).toBeUndefined();
    expect(uploaded.status).toBe(200);
    const photo = uploaded.data!.photo;
    expect(photo.storagePath).toMatch(new RegExp(`^products/${draftId}/identification/`));
    expect(await squareCalls()).toEqual([]);

    // The file is really there, behind its token URL.
    const file = await fetch(photo.url.replace('https://firebasestorage.googleapis.com', `http://${process.env['FIREBASE_STORAGE_EMULATOR_HOST'] ?? '127.0.0.1:9199'}`));
    expect(file.status).toBe(200);

    const stored = await getFirestoreDoc('products', draftId);
    expect(stored!['identificationPhoto']).toMatchObject({
      storagePath: photo.storagePath,
      source: 'walkthrough',
    });

    const sold = await makeSellable({ id: draftId });
    expect(sold.status).toBe(200);
    expect(await imageUploads()).toHaveLength(1);
    expect(sold.data!.product.squareCache.imageUrl).toMatch(/square-mock\.example\.com/);
  });

  it('never sends listing photos to Square, and removes one on request', async () => {
    const created = await createProduct({
      artistId: 'artist-int-1',
      status: 'draft',
      name: 'Teal cowl',
      priceCents: 3000,
      quantity: 1,
      countVerified: true,
    });
    const id = created.data!.product.id;
    await makeSellable({ id });
    await fetch(`${SQUARE_MOCK}/_mock/reset`, { method: 'POST' });

    const first = await uploadPhoto({ productId: id, kind: 'listing', imageBase64: PNG, contentType: 'image/png' });
    const second = await uploadPhoto({ productId: id, kind: 'listing', imageBase64: PNG, contentType: 'image/png' });
    expect(second.data!.product.listingPhotos).toHaveLength(2);
    expect(await imageUploads()).toEqual([]);

    const removed = await removePhoto({ productId: id, storagePath: first.data!.photo.storagePath });
    expect(removed.status).toBe(200);
    const stored = await getFirestoreDoc('products', id);
    expect((stored!['listingPhotos'] as Array<{ storagePath: string }>).map((p) => p.storagePath)).toEqual([
      second.data!.photo.storagePath,
    ]);
  });

  it('saves a draft without a maker or price, and writes nothing to Square', async () => {
    const created = await createProduct({
      artistId: '',
      status: 'draft',
      name: 'Striped shawl',
      priceCents: 0,
      quantity: 1,
      etsyIntent: 'undecided',
      listingMode: 'individual',
    });

    expect(created.error).toBeUndefined();
    expect(created.status).toBe(200);
    const product = created.data!.product;
    expect(product.status).toBe('draft');
    expect(product.squareItemId).toBe('');

    expect(await squareCalls()).toEqual([]);

    const stored = await getFirestoreDoc('products', product.id);
    expect(stored!['squareItemId']).toBe('');
    expect(stored!['listingMode']).toBe('individual');
  });

  it("keeps a draft out of Square while its artist's split is not set", async () => {
    const created = await createProduct({
      artistId: 'artist-no-split',
      status: 'draft',
      name: 'Felt bird',
      priceCents: 1200,
      quantity: 1,
      countVerified: true,
    });
    expect(created.status).toBe(200);

    const sold = await makeSellable({ id: created.data!.product.id });
    expect(sold.status).toBe(400);
    expect(JSON.stringify(sold.raw)).toContain("The artist's commission split");
    expect(await squareCalls()).toEqual([]);

    const stored = await getFirestoreDoc('products', created.data!.product.id);
    expect(stored!['status']).toBe('draft');
    expect(stored!['squareItemId']).toBe('');
  });

  it('edits a draft in Firestore only, then puts it in Square with its price and stock', async () => {
    const created = await createProduct({
      artistId: 'artist-int-1',
      status: 'draft',
      name: 'Crochet pumpkin',
      priceCents: 0,
      quantity: 18,
      countVerified: false,
    });
    expect(created.status).toBe(200);
    const draft = created.data!.product;

    // Priced and renamed while still a draft: still nothing in Square.
    const edited = await updateProduct({
      id: draft.id,
      name: 'Crochet pumpkin, small',
      priceCents: 500,
      quantity: 20,
      countVerified: true,
    });
    expect(edited.error).toBeUndefined();
    expect(edited.status).toBe(200);
    expect(await squareCalls()).toEqual([]);

    const storedDraft = await getFirestoreDoc('products', draft.id);
    expect((storedDraft!['squareCache'] as { name: string }).name).toBe(
      'Crochet pumpkin, small',
    );
    const draftVariants = storedDraft!['variants'] as Array<{
      priceCents: number;
      quantity: number;
    }>;
    expect(draftVariants[0]).toMatchObject({ priceCents: 500, quantity: 20 });
    expect(storedDraft!['countVerified']).toBe(true);

    // Make sellable: the Square item appears with the draft's price and stock.
    const sold = await makeSellable({ id: draft.id });
    expect(sold.error).toBeUndefined();
    expect(sold.status).toBe(200);
    const product = sold.data!.product;
    expect(product.status).toBe('active');
    expect(product.squareItemId).not.toBe('');

    const inSquare = await squareItem(product.squareItemId);
    expect(inSquare.item_data.name).toBe('Crochet pumpkin, small');
    expect(inSquare.item_data.variations).toHaveLength(1);
    const variation = inSquare.item_data.variations[0];
    expect(Number(variation.item_variation_data.price_money.amount)).toBe(500);

    expect((await stockSet()).get(variation.id)).toBe('20');

    const stored = await getFirestoreDoc('products', product.id);
    expect(stored!['status']).toBe('active');
    expect(stored!['squareItemId']).toBe(product.squareItemId);
    const variants = stored!['variants'] as Array<{ id: string; squareVariationId?: string }>;
    // The variant keeps its id and now points at its Square variation.
    expect(variants[0].id).toBe(draft.variants[0].id);
    expect(variants[0].squareVariationId).toBe(variation.id);
  });

  it('refuses to make a draft sellable while it has no price, before reaching Square', async () => {
    const created = await createProduct({
      artistId: 'artist-int-1',
      status: 'draft',
      name: 'Crochet blanket',
      priceCents: 0,
      quantity: 2,
    });
    expect(created.status).toBe(200);

    const result = await makeSellable({ id: created.data!.product.id });

    expect(result.status).not.toBe(200);
    expect(JSON.stringify(result.error)).toContain('A price on every variant');
    expect(await squareCalls()).toEqual([]);

    const stored = await getFirestoreDoc('products', created.data!.product.id);
    expect(stored!['status']).toBe('draft');
  });

  it('will not make a draft active through an edit', async () => {
    const created = await createProduct({
      artistId: 'artist-int-1',
      status: 'draft',
      name: 'Bar necklace',
      priceCents: 2000,
      quantity: 3,
    });
    expect(created.status).toBe(200);

    const result = await updateProduct({
      id: created.data!.product.id,
      status: 'active',
    });

    expect(result.status).not.toBe(200);
    expect(JSON.stringify(result.error)).toContain('Make sellable');
    expect(await squareCalls()).toEqual([]);
  });
});

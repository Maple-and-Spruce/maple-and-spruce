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
import {
  createClient,
  productCatalogApi,
  syncConflictsApi,
} from '@maple/ts/firebase/api-contract';

/**
 * Settling a conflict between our products and Square (ADR-012), called the way
 * the portal calls it. What a unit test cannot show: that "keep ours" reaches
 * Square, and that a settled conflict stays settled.
 */
const SQUARE_MOCK = EMULATOR_CONFIG.squareMockServerUrl;

describe('Sync conflicts', () => {
  let idToken: string;
  let otherToken: string;

  const send = async (router: string, route: string, data: unknown) => {
    const result = await callFunction<unknown, unknown>({
      functionName: `${router}/${route}`,
      data,
      idToken,
    });
    if (result.status !== 200) throw new Error(JSON.stringify(result.error));
    return result.data;
  };
  const conflicts = createClient(syncConflictsApi, send);
  const catalog = createClient(productCatalogApi, send);

  /** The quantities sent to Square since the last reset. */
  async function quantitiesSent(): Promise<string[]> {
    const { requests } = (await (await fetch(`${SQUARE_MOCK}/_mock/requests`)).json()) as {
      requests: Array<{ path: string; body?: unknown }>;
    };
    return requests
      .filter((r) => r.path === '/v2/inventory/changes/batch-create')
      .flatMap((r) => JSON.stringify(r.body).match(/"quantity":"?\d+/g) ?? [])
      .map((q) => q.replace(/\D/g, ''));
  }

  const seedConflict = (id: string, productId: string, quantity: number) =>
    setFirestoreDoc('syncConflicts', id, {
      productId,
      type: 'quantity_mismatch',
      detectedAt: new Date('2027-01-02T03:04:05.000Z'),
      localState: { quantity, price: 3200, name: 'Test Mug' },
      externalState: { system: 'square', quantity: 1, price: 3200, name: 'Test Mug' },
      status: 'pending',
    });

  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
    const admin = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    const other = await createTestUser(NON_ADMIN_USER.email, NON_ADMIN_USER.password);
    idToken = admin.idToken;
    otherToken = other.idToken;
    await setFirestoreDoc('admins', admin.uid, { userId: admin.uid, email: admin.email });
    await fetch(`${SQUARE_MOCK}/_mock/reset`, { method: 'POST' });
  }, 30000);

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  it('is for admins only', async () => {
    for (const name of Object.keys(syncConflictsApi.routes)) {
      const functionName = `syncConflicts/${name}`;
      expect((await callFunction({ functionName, data: {} })).status, name).toBe(401);
      expect(
        (await callFunction({ functionName, data: {}, idToken: otherToken })).status,
        name
      ).toBe(403);
    }
  }, 60000);

  it('finds nothing when nothing is linked', async () => {
    expect(await conflicts.detectSyncConflicts({ system: 'square' })).toEqual({
      detected: 0,
      updated: 0,
      conflicts: [],
    });
  }, 60000);

  it('keeping ours sends our quantity to Square, once', async () => {
    const { product } = await catalog.createProduct({
      artistId: 'artist-test',
      status: 'active',
      name: 'Test Mug',
      priceCents: 3200,
      quantity: 4,
    });
    await seedConflict('conflict-ours', product.id, 4);
    const listed = await conflicts.getSyncConflicts({ productId: product.id });
    expect(listed.conflicts).toMatchObject([
      { id: 'conflict-ours', detectedAt: new Date('2027-01-02T03:04:05.000Z') },
    ]);
    expect((await conflicts.getSyncConflictSummary({})).summary.pending).toBe(1);

    await fetch(`${SQUARE_MOCK}/_mock/reset`, { method: 'POST' });
    const { conflict } = await conflicts.resolveSyncConflict({
      conflictId: 'conflict-ours',
      resolution: 'use_local',
    });
    expect(conflict).toMatchObject({ status: 'resolved', resolution: 'use_local' });
    expect(conflict.resolvedAt).toBeInstanceOf(Date);
    expect(await quantitiesSent()).toEqual(['4']);

    await expect(
      conflicts.resolveSyncConflict({ conflictId: 'conflict-ours', resolution: 'use_local' })
    ).rejects.toThrow('already resolved');
    expect(await quantitiesSent()).toEqual(['4']);
    expect((await conflicts.getSyncConflictSummary({})).summary.pending).toBe(0);
    expect(await getFirestoreDoc('syncConflicts', 'conflict-ours')).not.toHaveProperty('__meta');
  }, 60000);

  it('lists conflicts newest first, and narrows them by each filter', async () => {
    const seed = (
      id: string,
      day: string,
      type: string,
      status: string,
      system: string
    ) =>
      setFirestoreDoc('syncConflicts', id, {
        productId: `product-${id}`,
        type,
        status,
        detectedAt: new Date(`${day}T12:00:00.000Z`),
        localState: { quantity: 2, price: 1500, name: 'Test Scarf' },
        externalState: { system, quantity: 1, price: 1500, name: 'Test Scarf' },
      });
    await seed('list-old', '2027-02-01', 'price_mismatch', 'pending', 'etsy');
    await seed('list-new', '2027-02-03', 'missing_external', 'pending', 'square');
    await seed('list-done', '2027-02-02', 'price_mismatch', 'resolved', 'square');

    // Other tests leave their own conflicts behind; look only at these.
    const ids = async (
      filter: Parameters<typeof conflicts.getSyncConflicts>[0]
    ) =>
      (await conflicts.getSyncConflicts(filter)).conflicts
        .map((c) => c.id)
        .filter((id) => id.startsWith('list-'));

    expect(await ids({})).toEqual(['list-new', 'list-done', 'list-old']);
    expect(await ids({ status: 'pending' })).toEqual(['list-new', 'list-old']);
    expect(await ids({ type: 'price_mismatch' })).toEqual(['list-done', 'list-old']);
    expect(await ids({ system: 'etsy' })).toEqual(['list-old']);
    expect(await ids({ productId: 'product-list-done' })).toEqual(['list-done']);
    expect(
      await ids({ status: 'pending', type: 'price_mismatch', system: 'square' })
    ).toEqual([]);
  }, 60000);

  it('sends a product\'s quantities to Square by hand', async () => {
    const { product } = await catalog.createProduct({
      artistId: 'artist-test',
      status: 'active',
      name: 'Test Bowl',
      priceCents: 2800,
      quantity: 7,
    });
    await fetch(`${SQUARE_MOCK}/_mock/reset`, { method: 'POST' });
    expect(await catalog.syncInventoryToSquare({ productId: product.id })).toEqual({
      success: true,
      syncedVariants: 1,
    });
    expect(await quantitiesSent()).toEqual(['7']);
  }, 60000);
});

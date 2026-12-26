import {
  createTestUser,
  clearAuthEmulator,
  clearFirestoreEmulator,
  setFirestoreDoc,
  callFunction,
  ADMIN_USER,
  NON_ADMIN_USER,
} from '@maple/firebase/integration-test-utils';
import { createClient, productsApi } from '@maple/ts/firebase/api-contract';

/**
 * A sale entered by hand on the products router (#72), called the way the
 * portal calls it. It decides what an artist is owed, so what matters is the
 * split, the stock it takes, and that it is refused when there is none.
 */
describe('Sales', () => {
  let idToken: string;
  let otherToken: string;
  const api = createClient(productsApi, async (router, route, data) => {
    const result = await callFunction<unknown, unknown>({
      functionName: `${router}/${route}`,
      data,
      idToken,
    });
    if (result.status !== 200) throw new Error(JSON.stringify(result.error));
    return result.data;
  });

  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
    const admin = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    const other = await createTestUser(NON_ADMIN_USER.email, NON_ADMIN_USER.password);
    idToken = admin.idToken;
    otherToken = other.idToken;
    await setFirestoreDoc('admins', admin.uid, { userId: admin.uid, email: admin.email });
    const now = new Date();
    await setFirestoreDoc('artists', 'artist-potter', {
      name: 'Test Potter',
      email: 'test.potter@example.com',
      defaultCommissionRate: 0.2,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });
    await setFirestoreDoc('products', 'prod-mug', {
      artistId: 'artist-potter',
      status: 'active',
      variants: [{ id: 'var-1', label: 'Default', priceCents: 5000, quantity: 3, sku: 'MUG' }],
      squareCache: { name: 'Test Mug', syncedAt: now },
      createdAt: now,
      updatedAt: now,
    });
  }, 30000);

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  it('is for admins and clerks', async () => {
    for (const functionName of ['products/getSales', 'products/recordSale']) {
      expect((await callFunction({ functionName, data: {} })).status).toBe(401);
      expect((await callFunction({ functionName, data: {}, idToken: otherToken })).status).toBe(403);
    }
  });

  it('splits the money and takes the stock', async () => {
    const { sale } = await api.recordSale({
      productId: 'prod-mug',
      quantitySold: 2,
      soldAt: '2027-01-15T17:00:00.000Z',
    });
    expect(sale).toMatchObject({
      salePrice: 100,
      commission: 20,
      artistEarnings: 80,
      soldAt: new Date('2027-01-15T17:00:00.000Z'),
    });
    const { product } = await api.getProduct({ id: 'prod-mug' });
    expect(product.variants[0].quantity).toBe(1);

    const inJanuary = { from: '2027-01-01T00:00:00.000Z', to: '2027-01-31T23:59:59.999Z' };
    expect((await api.getSales(inJanuary)).sales.map((s) => s.id)).toEqual([sale.id]);
    expect((await api.getSales({ from: '2027-02-01T00:00:00.000Z' })).sales).toEqual([]);
  });

  it('refuses to sell more than there are', async () => {
    await expect(api.recordSale({ productId: 'prod-mug', quantitySold: 2 })).rejects.toThrow();
    const { product } = await api.getProduct({ id: 'prod-mug' });
    expect(product.variants[0].quantity).toBe(1);
    expect((await api.getSales({})).sales).toHaveLength(1);
  });
});

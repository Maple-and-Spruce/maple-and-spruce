/**
 * The Sales card on Home (#235), through the real route with Square served by
 * the mock (`routes/sales-orders.ts`).
 *
 * What only this level proves: the queries we send are ones Square accepts, a
 * result over several pages is read to the end, our own records place each sale,
 * and only the people who can open /sales get an answer.
 */
import {
  ADMIN_USER,
  NON_ADMIN_USER,
  EMULATOR_CONFIG,
  callFunction,
  clearAuthEmulator,
  clearFirestoreEmulator,
  createTestUser,
  setFirestoreDoc,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import { salesPeriodWindows } from '@maple/ts/domain';
import { createClient, productCatalogApi } from '@maple/ts/firebase/api-contract';

const SQUARE_MOCK = EMULATOR_CONFIG.squareMockServerUrl;
const ROUTE = 'productCatalog/getSalesSummary';

const post = (path: string, body?: object) =>
  fetch(`${SQUARE_MOCK}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });

const usd = (amount: number) => ({ amount, currency: 'USD' });

describe('sales summary', () => {
  let admin: TestUser;
  let other: TestUser;
  let locationId: string;

  const api = createClient(productCatalogApi, async (router, route, data) => {
    const result = await callFunction<unknown, unknown>({
      functionName: `${router}/${route}`,
      data,
      idToken: admin.idToken,
    });
    if (result.status !== 200) throw new Error(JSON.stringify(result.error));
    return result.data;
  });

  /** The location the function asked Square about, read off its own request. */
  const askedLocation = async (): Promise<string> => {
    await api.getSalesSummary({});
    const body = (await (await fetch(`${SQUARE_MOCK}/_mock/requests`)).json()) as {
      requests: Array<{ path: string; body: { location_ids?: string[] } }>;
    };
    const search = body.requests.find((r) => r.path.endsWith('/v2/orders/search'));
    const location = search?.body.location_ids?.[0];
    if (!location) throw new Error('Square was not asked for orders');
    return location;
  };

  const seed = (orders: Record<string, unknown>[]) =>
    post('/_mock/sales-orders', {
      orders: orders.map((o) => ({ location_id: locationId, state: 'COMPLETED', ...o })),
    });

  beforeAll(async () => {
    await clearAuthEmulator();
    admin = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    other = await createTestUser(NON_ADMIN_USER.email, NON_ADMIN_USER.password);
  }, 30000);

  beforeEach(async () => {
    await post('/_mock/reset');
    await clearFirestoreEmulator();
    await setFirestoreDoc('admins', admin.uid, { userId: admin.uid, email: admin.email });
    locationId = await askedLocation();
  }, 30000);

  afterAll(async () => {
    await post('/_mock/reset');
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  it('is for admins and clerks', async () => {
    const as = async (user?: TestUser) =>
      (await callFunction({ functionName: ROUTE, data: {}, idToken: user?.idToken })).status;
    expect(await as()).toBe(401);
    expect(await as(other)).toBe(403);
    await setFirestoreDoc('userRoles', other.uid, { roles: ['lesson-teacher', 'mt-teacher'] });
    expect(await as(other)).toBe(403);
    await setFirestoreDoc('userRoles', other.uid, { roles: ['clerk'] });
    expect(await as(other)).toBe(200);
  });

  it('adds up every page, placing each sale from our own records', async () => {
    const now = new Date();
    // The start of today, so the test holds at any hour of any day.
    const at = salesPeriodWindows('today', now).current.start.toISOString();
    const line = (gross: number, over: object = {}) => ({
      uid: 'l1',
      quantity: '1',
      item_type: 'ITEM',
      gross_sales_money: usd(gross),
      total_discount_money: usd(0),
      total_tax_money: usd(Math.round(gross * 0.06)),
      ...over,
    });
    const paidBy = (id: string, status = 'CAPTURED') => [
      { id, payment_id: id, type: 'CARD', created_at: at, card_details: { status } },
    ];

    await setFirestoreDoc('registrations', 'reg-web', {
      classId: 'class-1',
      customerName: 'Robin Ashfield',
      customerEmail: 'robin@example.com',
      quantity: 1,
      status: 'confirmed',
      source: 'web',
      createdAt: now,
      updatedAt: now,
    });
    await setFirestoreDoc('lessonScheduledCharges', 'chg-1', {
      studentId: 'stu-1',
      ruleId: 'rule-1',
      lessonIds: ['les-1'],
      amountCents: 4125,
      dueAt: now,
      status: 'paid',
      idempotencyKey: 'k1',
      squarePaymentId: 'pay-lesson',
      createdAt: now,
      updatedAt: now,
    });
    await setFirestoreDoc('products', 'prod-mug', {
      artistId: 'artist-1',
      status: 'active',
      variants: [
        { id: 'v1', label: 'Default', priceCents: 2000, quantity: 3, sku: 'MUG', squareVariationId: 'var-mug' },
      ],
      squareCache: { name: 'Test Mug', syncedAt: now },
      createdAt: now,
      updatedAt: now,
    });

    await seed([
      // Hosted checkout: paid, and still OPEN.
      {
        id: 'o-class',
        state: 'OPEN',
        reference_id: 'reg-web',
        created_at: at,
        net_amount_due_money: usd(0),
        tenders: paidBy('pay-class'),
        line_items: [line(6500, { total_discount_money: usd(500) })],
      },
      // A declined card leaves an open order that was never a sale.
      {
        id: 'o-declined',
        state: 'OPEN',
        created_at: at,
        net_amount_due_money: usd(24000),
        tenders: paidBy('pay-declined', 'FAILED'),
        line_items: [line(24000)],
      },
      // Card on file: Square makes the order itself, with a bare amount.
      {
        id: 'o-lesson',
        closed_at: at,
        tenders: paidBy('pay-lesson'),
        line_items: [line(4125, { item_type: 'CUSTOM_AMOUNT' })],
      },
      {
        id: 'o-shop',
        closed_at: at,
        tenders: paidBy('pay-shop'),
        line_items: [
          line(2000, { catalog_object_id: 'var-mug' }),
          line(700, { uid: 'l2', item_type: 'CUSTOM_AMOUNT' }),
        ],
      },
      {
        id: 'o-gift',
        closed_at: at,
        tenders: paidBy('pay-gift'),
        line_items: [line(5000, { item_type: 'GIFT_CARD' })],
      },
      {
        id: 'o-refund',
        closed_at: at,
        returns: [
          {
            source_order_id: 'o-lesson',
            return_line_items: [
              { uid: 'r1', quantity: '1', item_type: 'CUSTOM_AMOUNT', total_money: usd(1000) },
            ],
          },
        ],
      },
    ]);

    const { summary } = await api.getSalesSummary({});
    expect(summary.today.current).toEqual({
      grossCents: 13325,
      discountCents: 500,
      returnCents: 0,
      netCents: 12825,
      transactions: 3,
      averageCents: 4275,
      refundsByAmountCents: 1000,
    });
    expect(summary.today.split).toEqual([
      { category: 'shop', netCents: 2000 },
      { category: 'classes', netCents: 6000 },
      { category: 'lessons', netCents: 4125 },
      { category: 'other', netCents: 700 },
    ]);
    expect(summary.month.current.netCents).toBe(12825);
  }, 30000);

  it('answers with zeros when Square has nothing', async () => {
    const { summary, asOf } = await api.getSalesSummary({});
    expect(summary.month.current).toMatchObject({ netCents: 0, transactions: 0, averageCents: null });
    expect(asOf).toBeInstanceOf(Date);
  });
});

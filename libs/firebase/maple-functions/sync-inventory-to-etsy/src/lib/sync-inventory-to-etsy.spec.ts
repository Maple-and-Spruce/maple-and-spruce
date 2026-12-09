import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { EtsyListingInventory } from '@maple/firebase/etsy';

/**
 * Unit tests for the shared Etsy inventory push and its admin callable.
 */

const mocks = vi.hoisted(() => ({
  productFindById: vi.fn(),
  updateEtsyCache: vi.fn(),
  getInventory: vi.fn(),
  updateInventory: vi.fn(),
  updateListing: vi.fn(),
}));

const captured = vi.hoisted(() => ({
  handler: undefined as unknown as (
    data: unknown,
    context: unknown,
    secrets: Record<string, string>,
    strings: Record<string, string>
  ) => Promise<unknown>,
}));

const mockFunctionsEndpoint = vi.hoisted(() => {
  function handle<TReq, TRes>(
    handler: (
      data: TReq,
      ctx: unknown,
      secrets: Record<string, string>,
      strings: Record<string, string>
    ) => Promise<TRes>
  ) {
    captured.handler = handler as typeof captured.handler;
    return handler;
  }

  return {
    usingSecrets: () => ({
      usingStrings: () => ({
        requiringRole: () => ({ handle }),
      }),
    }),
  };
});

vi.mock('@maple/firebase/functions', () => ({
  Functions: { endpoint: mockFunctionsEndpoint },
  Role: { Admin: 'admin' },
}));

vi.mock('@maple/firebase/database', () => ({
  ProductRepository: {
    findById: mocks.productFindById,
    updateEtsyCache: mocks.updateEtsyCache,
  },
  FirestoreTokenStorage: {},
}));

// The real stripServerFields: what is PUT must be what Etsy would accept.
const realInventory = vi.hoisted(() => ({
  strip: undefined as unknown as (i: EtsyListingInventory) => unknown,
}));

vi.mock('@maple/firebase/etsy', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@maple/firebase/etsy')>();
  const service = new actual.InventoryService({} as never);
  realInventory.strip = (i) => service.stripServerFields(i);
  return {
    ...actual,
    EtsyClient: class {
      inventory = {
        getInventory: mocks.getInventory,
        updateInventory: mocks.updateInventory,
        stripServerFields: (i: EtsyListingInventory) => realInventory.strip(i),
      };
      listings = { updateListing: mocks.updateListing };
    },
  };
});

import {
  applyProductQuantities,
  pushInventoryToEtsy,
  createEtsyClient,
} from './sync-inventory-to-etsy';
import type { Product } from '@maple/ts/domain';

const secrets = { ETSY_API_KEY: 'key', ETSY_SHARED_SECRET: 'secret' };
const strings = { ETSY_REDIRECT_URI: 'https://example.com/callback' };

function offering(id: number, quantity: number, isEnabled = true) {
  return {
    offering_id: id,
    quantity,
    is_enabled: isEnabled,
    is_deleted: false,
    price: { amount: 2500, divisor: 100, currency_code: 'USD' },
  };
}

function inventory(
  products: Array<{ id: number; sku: string; quantity: number; enabled?: boolean; deleted?: boolean }>
): EtsyListingInventory {
  return {
    products: products.map((p) => ({
      product_id: p.id,
      sku: p.sku,
      is_deleted: p.deleted ?? false,
      offerings: [offering(p.id * 10, p.quantity, p.enabled ?? true)],
      property_values: [],
    })),
    price_on_property: [],
    quantity_on_property: [],
    sku_on_property: [],
  };
}

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 'product-1',
    artistId: 'artist-1',
    status: 'active',
    etsyListingId: '12345',
    etsyCache: {
      title: 'Hoop earrings',
      taxonomyId: 1,
      state: 'active',
      syncedAt: new Date('2026-12-01'),
    },
    squareCache: { name: 'Hoop earrings', syncedAt: new Date('2026-12-01') },
    variants: [
      { id: 'var-1', label: 'Regular', sku: 'SKU-001', priceCents: 2500, quantity: 8 },
    ],
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...overrides,
  } as Product;
}

const multi = (a: number, b: number) =>
  product({
    variants: [
      { id: 'var-a', label: 'Small', sku: 'SKU-S', priceCents: 2000, quantity: a, etsyProductId: 100 },
      { id: 'var-b', label: 'Large', sku: 'SKU-L', priceCents: 3000, quantity: b, etsyProductId: 101 },
    ],
  });

describe('applyProductQuantities', () => {
  it('gives a single-variant product every offering on the listing', () => {
    const current = inventory([{ id: 1, sku: 'whatever', quantity: 3 }]);
    const { payload, totalQuantity, changed } = applyProductQuantities(
      product(),
      current,
      realInventory.strip(current) as never
    );
    expect(payload.products[0].offerings[0]).toMatchObject({ quantity: 8, is_enabled: true });
    expect(totalQuantity).toBe(8);
    expect(changed).toBe(true);
  });

  it('matches variants by etsyProductId even when SKUs disagree', () => {
    const current = inventory([
      { id: 100, sku: '', quantity: 9 },
      { id: 101, sku: 'other', quantity: 9 },
    ]);
    const { payload } = applyProductQuantities(
      multi(5, 2),
      current,
      realInventory.strip(current) as never
    );
    expect(payload.products.map((p) => p.offerings[0].quantity)).toEqual([5, 2]);
  });

  it('falls back to SKU, and leaves an unmatched Etsy product as it is', () => {
    const current = inventory([
      { id: 900, sku: 'SKU-L', quantity: 9 },
      { id: 901, sku: 'NOT-OURS', quantity: 4 },
    ]);
    const { payload, totalQuantity } = applyProductQuantities(
      multi(5, 1),
      current,
      realInventory.strip(current) as never
    );
    expect(payload.products.map((p) => p.offerings[0].quantity)).toEqual([1, 4]);
    expect(totalQuantity).toBe(5);
  });

  it('skips deleted Etsy products when pairing GET and stripped rows', () => {
    const current = inventory([
      { id: 100, sku: 'SKU-S', quantity: 9, deleted: true },
      { id: 101, sku: 'SKU-L', quantity: 9 },
    ]);
    const { payload } = applyProductQuantities(
      multi(5, 2),
      current,
      realInventory.strip(current) as never
    );
    expect(payload.products).toHaveLength(1);
    expect(payload.products[0]).toMatchObject({ sku: 'SKU-L' });
    expect(payload.products[0].offerings[0].quantity).toBe(2);
  });

  it('disables a sold-out variant instead of setting it to 0', () => {
    const current = inventory([
      { id: 100, sku: 'SKU-S', quantity: 1 },
      { id: 101, sku: 'SKU-L', quantity: 3 },
    ]);
    const { payload, totalQuantity } = applyProductQuantities(
      multi(0, 3),
      current,
      realInventory.strip(current) as never
    );
    expect(payload.products[0].offerings[0]).toMatchObject({ quantity: 1, is_enabled: false });
    expect(totalQuantity).toBe(3);
  });

  it('re-enables a restocked variant', () => {
    const current = inventory([
      { id: 100, sku: 'SKU-S', quantity: 1, enabled: false },
      { id: 101, sku: 'SKU-L', quantity: 3 },
    ]);
    const { payload } = applyProductQuantities(
      multi(2, 3),
      current,
      realInventory.strip(current) as never
    );
    expect(payload.products[0].offerings[0]).toMatchObject({ quantity: 2, is_enabled: true });
  });

  it('reports no change when Etsy already shows these quantities', () => {
    const current = inventory([
      { id: 100, sku: 'SKU-S', quantity: 5 },
      { id: 101, sku: 'SKU-L', quantity: 2 },
    ]);
    const { changed } = applyProductQuantities(
      multi(5, 2),
      current,
      realInventory.strip(current) as never
    );
    expect(changed).toBe(false);
  });
});

describe('pushInventoryToEtsy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const client = () => createEtsyClient(secrets, strings);

  it('PUTs the full inventory with only the quantity changed', async () => {
    mocks.getInventory.mockResolvedValue(
      inventory([
        { id: 100, sku: 'SKU-S', quantity: 5 },
        { id: 101, sku: 'SKU-L', quantity: 3 },
      ])
    );

    const result = await pushInventoryToEtsy(client(), multi(5, 2));

    expect(result).toEqual({ action: 'updated', totalQuantity: 7 });
    expect(mocks.getInventory).toHaveBeenCalledWith(12345);
    expect(mocks.updateInventory).toHaveBeenCalledWith(12345, {
      products: [
        { sku: 'SKU-S', offerings: [{ price: 25, quantity: 5, is_enabled: true }], property_values: [] },
        { sku: 'SKU-L', offerings: [{ price: 25, quantity: 2, is_enabled: true }], property_values: [] },
      ],
      price_on_property: [],
      quantity_on_property: [],
      sku_on_property: [],
    });
    expect(mocks.updateEtsyCache).toHaveBeenCalledWith(
      'product-1',
      '12345',
      expect.objectContaining({ state: 'active', syncedAt: expect.any(Date) })
    );
  });

  it('writes nothing to Etsy or Firestore when the listing already matches', async () => {
    mocks.getInventory.mockResolvedValue(
      inventory([{ id: 1, sku: 'SKU-001', quantity: 8 }])
    );

    const result = await pushInventoryToEtsy(client(), product());

    expect(result).toEqual({ action: 'unchanged' });
    expect(mocks.updateInventory).not.toHaveBeenCalled();
    expect(mocks.updateEtsyCache).not.toHaveBeenCalled();
  });

  it('takes a sold-out listing off sale instead of PUTting 0', async () => {
    mocks.getInventory.mockResolvedValue(
      inventory([{ id: 1, sku: 'SKU-001', quantity: 1 }])
    );

    const result = await pushInventoryToEtsy(
      client(),
      product({
        variants: [{ id: 'var-1', label: 'Regular', sku: 'SKU-001', priceCents: 2500, quantity: 0 }],
      })
    );

    expect(result).toEqual({ action: 'deactivated' });
    expect(mocks.updateListing).toHaveBeenCalledWith(12345, { state: 'inactive' });
    expect(mocks.updateInventory).not.toHaveBeenCalled();
    expect(mocks.updateEtsyCache).toHaveBeenCalledWith(
      'product-1',
      '12345',
      expect.objectContaining({ state: 'inactive' })
    );
  });

  it('does not deactivate again a listing already inactive', async () => {
    mocks.getInventory.mockResolvedValue(
      inventory([{ id: 1, sku: 'SKU-001', quantity: 1 }])
    );

    const result = await pushInventoryToEtsy(
      client(),
      product({
        etsyCache: { title: 't', taxonomyId: 1, state: 'inactive', syncedAt: new Date() },
        variants: [{ id: 'var-1', label: 'Regular', sku: 'SKU-001', priceCents: 2500, quantity: 0 }],
      })
    );

    expect(result).toEqual({ action: 'unchanged' });
    expect(mocks.updateListing).not.toHaveBeenCalled();
  });

  it('leaves a sold-out draft listing alone', async () => {
    mocks.getInventory.mockResolvedValue(
      inventory([{ id: 1, sku: 'SKU-001', quantity: 1 }])
    );

    const result = await pushInventoryToEtsy(
      client(),
      product({
        etsyCache: { title: 't', taxonomyId: 1, state: 'draft', syncedAt: new Date() },
        variants: [{ id: 'var-1', label: 'Regular', sku: 'SKU-001', priceCents: 2500, quantity: 0 }],
      })
    );

    expect(result.action).toBe('skipped');
    expect(mocks.updateListing).not.toHaveBeenCalled();
    expect(mocks.updateInventory).not.toHaveBeenCalled();
  });

  it('skips a product with no Etsy listing', async () => {
    const result = await pushInventoryToEtsy(
      client(),
      product({ etsyListingId: undefined })
    );
    expect(result.action).toBe('skipped');
    expect(mocks.getInventory).not.toHaveBeenCalled();
  });
});

describe('syncInventoryToEtsy (admin callable)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('pushes the product and reports what happened', async () => {
    mocks.productFindById.mockResolvedValue(product());
    mocks.getInventory.mockResolvedValue(
      inventory([{ id: 1, sku: 'SKU-001', quantity: 3 }])
    );

    const result = await captured.handler(
      { productId: 'product-1' },
      {},
      secrets,
      strings
    );

    expect(result).toEqual({ success: true, etsyListingId: '12345', action: 'updated' });
    expect(mocks.updateInventory).toHaveBeenCalledTimes(1);
  });

  it('returns error when product not found', async () => {
    mocks.productFindById.mockResolvedValue(undefined);
    const result = (await captured.handler({ productId: 'missing' }, {}, secrets, strings)) as {
      success: boolean;
      error: string;
    };
    expect(result.success).toBe(false);
    expect(result.error).toContain('not found');
  });

  it('returns error when product has no Etsy listing', async () => {
    mocks.productFindById.mockResolvedValue(product({ etsyListingId: undefined }));
    const result = (await captured.handler({ productId: 'product-1' }, {}, secrets, strings)) as {
      success: boolean;
      error: string;
    };
    expect(result.success).toBe(false);
    expect(result.error).toContain('not linked');
  });

  it('returns error when productId is missing', async () => {
    const result = (await captured.handler({}, {}, secrets, strings)) as {
      success: boolean;
      error: string;
    };
    expect(result.success).toBe(false);
    expect(result.error).toContain('productId is required');
  });
});

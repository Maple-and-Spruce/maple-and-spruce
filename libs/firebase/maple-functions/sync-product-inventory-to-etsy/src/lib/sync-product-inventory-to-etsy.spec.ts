import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Tests for the products/{id} trigger that pushes quantities to Etsy.
 *
 * Covers the loop guard (only a variant quantity change on a linked product
 * pushes), the fresh read, and that an Etsy failure is reported, not thrown.
 */

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  push: vi.fn(),
  reportSyncFailure: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  ProductRepository: { findById: mocks.findById },
}));

vi.mock('@maple/firebase/sync-alerts', () => ({
  reportSyncFailure: mocks.reportSyncFailure,
}));

vi.mock('@maple/firebase/maple-functions/sync-inventory-to-etsy', () => ({
  createEtsyClient: vi.fn(() => ({ kind: 'etsy-client' })),
  pushInventoryToEtsy: mocks.push,
  ETSY_SECRET_NAMES: ['ETSY_API_KEY', 'ETSY_SHARED_SECRET'],
  ETSY_STRING_NAMES: ['ETSY_REDIRECT_URI'],
}));

vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentWritten: vi.fn((_config, handler) => handler),
}));

vi.mock('firebase-functions/params', () => ({
  defineSecret: vi.fn((name: string) => ({ name, value: () => `mock-${name}` })),
  defineString: vi.fn((name: string) => ({ name, value: () => `mock-${name}` })),
}));

import {
  isEtsyQuantityChange,
  syncProductInventoryToEtsy,
} from './sync-product-inventory-to-etsy';

const handler = syncProductInventoryToEtsy as unknown as (
  event: unknown
) => Promise<void>;

function doc(
  quantities: number[],
  extra: Record<string, unknown> = { etsyListingId: '12345' }
): Record<string, unknown> {
  return {
    ...extra,
    variants: quantities.map((quantity, i) => ({ id: `var-${i}`, quantity })),
  };
}

function snapshot(data?: Record<string, unknown>) {
  return { exists: data !== undefined, data: () => data };
}

function event(before?: Record<string, unknown>, after?: Record<string, unknown>) {
  return {
    params: { productId: 'product-1' },
    data: { before: snapshot(before), after: snapshot(after) },
  };
}

describe('isEtsyQuantityChange', () => {
  it('is true when a variant quantity changed on a linked product', () => {
    expect(isEtsyQuantityChange(doc([3, 4]), doc([3, 2]))).toBe(true);
  });

  it('is false when only other fields changed (the push stamping etsyCache)', () => {
    expect(
      isEtsyQuantityChange(
        { ...doc([3]), etsyCache: { syncedAt: 1 } },
        { ...doc([3]), etsyCache: { syncedAt: 2 } }
      )
    ).toBe(false);
  });

  it('is false for a product with no Etsy listing', () => {
    expect(isEtsyQuantityChange(doc([3], {}), doc([2], {}))).toBe(false);
  });

  it('is false on create and delete', () => {
    expect(isEtsyQuantityChange(undefined, doc([3]))).toBe(false);
    expect(isEtsyQuantityChange(doc([3]), undefined)).toBe(false);
  });

  it('is true when a variant is added with stock', () => {
    expect(isEtsyQuantityChange(doc([3]), doc([3, 1]))).toBe(true);
  });
});

describe('syncProductInventoryToEtsy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const product = {
    id: 'product-1',
    etsyListingId: '12345',
    squareCache: { name: 'Hoop earrings' },
    variants: [{ id: 'var-0', quantity: 2 }],
  };

  it('pushes the freshly read product when a quantity changed', async () => {
    mocks.findById.mockResolvedValue(product);
    mocks.push.mockResolvedValue({ action: 'updated', totalQuantity: 2 });

    await handler(event(doc([3]), doc([2])));

    expect(mocks.findById).toHaveBeenCalledWith('product-1');
    expect(mocks.push).toHaveBeenCalledWith({ kind: 'etsy-client' }, product);
  });

  it('does nothing when no quantity changed (ends the echo)', async () => {
    await handler(event(doc([2]), { ...doc([2]), updatedAt: 'later' }));

    expect(mocks.findById).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('does nothing when the product was unlinked by the time it runs', async () => {
    mocks.findById.mockResolvedValue({ ...product, etsyListingId: undefined });

    await handler(event(doc([3]), doc([2])));

    expect(mocks.push).not.toHaveBeenCalled();
  });

  it('reports an Etsy failure instead of throwing', async () => {
    mocks.findById.mockResolvedValue(product);
    mocks.push.mockRejectedValue(new Error('Etsy 503'));

    await expect(handler(event(doc([3]), doc([2])))).resolves.toBeUndefined();

    expect(mocks.reportSyncFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'syncProductInventoryToEtsy',
        destination: 'Etsy',
        entityId: 'product-1',
      })
    );
  });
});

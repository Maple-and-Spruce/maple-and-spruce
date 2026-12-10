import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Tests for the sales/{id} trigger that takes an Etsy sale off Square stock.
 */

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  adjustQuantity: vi.fn(),
  reportSyncFailure: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  ProductRepository: { findById: mocks.findById },
}));

vi.mock('@maple/firebase/sync-alerts', () => ({
  reportSyncFailure: mocks.reportSyncFailure,
}));

vi.mock('@maple/firebase/square', () => ({
  Square: class {
    inventoryService = { adjustQuantity: mocks.adjustQuantity };
    locationId = 'LOC_DEFAULT';
  },
  SQUARE_SECRET_NAMES: ['SQUARE_ACCESS_TOKEN'],
  SQUARE_STRING_NAMES: ['SQUARE_LOCATION_ID'],
}));

vi.mock('firebase-functions/v2/firestore', () => ({
  onDocumentCreated: vi.fn((_config, handler) => handler),
}));

vi.mock('firebase-functions/params', () => ({
  defineSecret: vi.fn((name: string) => ({ name, value: () => `mock-${name}` })),
  defineString: vi.fn((name: string) => ({ name, value: () => `mock-${name}` })),
}));

import { syncEtsySaleToSquare } from './sync-etsy-sale-to-square';

const handler = syncEtsySaleToSquare as unknown as (event: unknown) => Promise<void>;

function event(sale: Record<string, unknown> | undefined, saleId = 'sale-1') {
  return { params: { saleId }, data: sale ? { data: () => sale } : undefined };
}

const product = {
  id: 'product-1',
  squareLocationId: 'LOC_1',
  squareCache: { name: 'Hoop earrings' },
  variants: [
    { id: 'var-a', quantity: 2, squareVariationId: 'VAR_A' },
    { id: 'var-b', quantity: 1, squareVariationId: 'VAR_B' },
  ],
};

const etsySale = { source: 'etsy', productId: 'product-1', variantId: 'var-b', quantitySold: 1 };

describe('syncEtsySaleToSquare', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("takes the sold quantity off the sold variant's Square variation, once per sale", async () => {
    mocks.findById.mockResolvedValue(product);

    await handler(event(etsySale));

    expect(mocks.adjustQuantity).toHaveBeenCalledWith({
      squareVariationId: 'VAR_B',
      locationId: 'LOC_1',
      quantityChange: -1,
      reason: 'Etsy sale',
      idempotencyKey: 'etsy-sale-sale-1',
    });
  });

  it('uses the default location when the product has none', async () => {
    mocks.findById.mockResolvedValue({ ...product, squareLocationId: undefined });

    await handler(event(etsySale));

    expect(mocks.adjustQuantity).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: 'LOC_DEFAULT' })
    );
  });

  it('ignores sales from any other source (an in-person sale is already in Square)', async () => {
    await handler(event({ ...etsySale, source: 'square' }));
    expect(mocks.findById).not.toHaveBeenCalled();
    expect(mocks.adjustQuantity).not.toHaveBeenCalled();
  });

  it('skips a variant with no Square variation', async () => {
    mocks.findById.mockResolvedValue({
      ...product,
      variants: [{ id: 'var-b', quantity: 1 }, { id: 'var-a', quantity: 1 }],
    });
    await handler(event(etsySale));
    expect(mocks.adjustQuantity).not.toHaveBeenCalled();
  });

  it('falls back to the only variant when the sale names none', async () => {
    mocks.findById.mockResolvedValue({
      ...product,
      variants: [{ id: 'var-1', quantity: 1, squareVariationId: 'VAR_ONLY' }],
    });
    await handler(event({ ...etsySale, variantId: undefined, quantitySold: 2 }));
    expect(mocks.adjustQuantity).toHaveBeenCalledWith(
      expect.objectContaining({ squareVariationId: 'VAR_ONLY', quantityChange: -2 })
    );
  });

  it('skips a sale for a product that no longer exists', async () => {
    mocks.findById.mockResolvedValue(undefined);
    await handler(event(etsySale));
    expect(mocks.adjustQuantity).not.toHaveBeenCalled();
  });

  it('reports a Square failure instead of throwing', async () => {
    mocks.findById.mockResolvedValue(product);
    mocks.adjustQuantity.mockRejectedValue(new Error('Square 500'));

    await expect(handler(event(etsySale))).resolves.toBeUndefined();
    expect(mocks.reportSyncFailure).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'syncEtsySaleToSquare', entityId: 'sale-1' })
    );
  });
});

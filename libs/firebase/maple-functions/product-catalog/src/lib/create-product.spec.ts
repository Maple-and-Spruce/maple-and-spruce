import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { FunctionContext } from '@maple/firebase/functions';
import type { SquareSecrets, SquareStrings } from '@maple/firebase/square';

/**
 * createProduct: an active product goes to Square first; a draft stays out of
 * Square until it is made sellable (#380).
 */

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  createItem: vi.fn(),
  setQuantities: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  ProductRepository: { create: mocks.create },
}));

vi.mock('@maple/firebase/square', () => ({
  Square: class {
    catalogService = { createItem: mocks.createItem };
    inventoryService = { setQuantities: mocks.setQuantities };
    locationId = 'loc-1';
  },
}));

import { createProduct } from './create-product';

const ctx = {} as FunctionContext;
const secrets = {} as SquareSecrets;
const strings = {} as SquareStrings;

const input = {
  artistId: 'artist-1',
  name: 'Crochet pumpkin, small',
  priceCents: 500,
  quantity: 20,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockImplementation(async (data: object) => ({ id: 'prod-1', ...data }));
  mocks.createItem.mockResolvedValue({
    squareItemId: 'SQ-ITEM-1',
    squareCatalogVersion: 1,
    variations: [{ variantId: 'var-1', squareVariationId: 'SQ-VAR-1', sku: 'prd_x' }],
    squareVariationId: 'SQ-VAR-1',
    sku: 'prd_x',
  });
});

describe('createProduct', () => {
  it('stores a draft without creating anything in Square', async () => {
    await createProduct({ ...input, status: 'draft' }, ctx, secrets, strings);

    expect(mocks.createItem).not.toHaveBeenCalled();
    expect(mocks.setQuantities).not.toHaveBeenCalled();
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'draft' }),
      null,
    );
  });

  it('creates an active product in Square, with its stock, before saving it', async () => {
    await createProduct({ ...input, status: 'active' }, ctx, secrets, strings);

    expect(mocks.createItem).toHaveBeenCalledTimes(1);
    expect(mocks.setQuantities).toHaveBeenCalledWith([
      { squareVariationId: 'SQ-VAR-1', locationId: 'loc-1', quantity: 20 },
    ]);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'active' }),
      expect.objectContaining({ squareItemId: 'SQ-ITEM-1' }),
    );
  });
});

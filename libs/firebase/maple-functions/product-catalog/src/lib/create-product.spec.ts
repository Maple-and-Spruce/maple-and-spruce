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
  findAll: vi.fn(),
  findArtist: vi.fn(),
  listItems: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  ProductRepository: { create: mocks.create, findAll: mocks.findAll },
  ArtistRepository: { findById: mocks.findArtist },
}));

vi.mock('@maple/firebase/square', () => ({
  Square: class {
    catalogService = { createItem: mocks.createItem, listItems: mocks.listItems };
    inventoryService = { setQuantities: mocks.setQuantities };
    locationId = 'loc-1';
  },
}));

vi.mock('@maple/firebase/functions', () => ({
  throwInvalidArgument: (message: string) => {
    throw new Error(message);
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
  mocks.findAll.mockResolvedValue([]);
  mocks.listItems.mockResolvedValue([]);
  mocks.findArtist.mockResolvedValue({ id: 'artist-1', name: 'Test Artist' });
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

  it("codes an active product from the artist's letter (#381)", async () => {
    mocks.findArtist.mockResolvedValue({ id: 'artist-1', name: 'Test Artist', codeLetter: 'M' });

    await createProduct({ ...input, status: 'active' }, ctx, secrets, strings);

    expect(mocks.createItem.mock.calls[0][0].variants[0].sku).toMatch(/^M[2-9A-HJ-NP-Z]{2}$/);
  });

  it('leaves the SKU to Square when the artist has no letter yet', async () => {
    await createProduct({ ...input, status: 'active' }, ctx, secrets, strings);

    expect(mocks.createItem.mock.calls[0][0].variants[0].sku).toBeUndefined();
  });

  it('refuses a draft whose typed SKU another product has, ignoring case', async () => {
    mocks.findAll.mockResolvedValue([{ id: 'other', variants: [{ sku: 'L7K' }] }]);

    await expect(
      createProduct(
        {
          ...input,
          status: 'draft',
          variants: [{ label: 'Regular', priceCents: 500, quantity: 1, sku: 'l7k' }],
        },
        ctx,
        secrets,
        strings,
      ),
    ).rejects.toThrow('Already in use on another item: L7K');
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

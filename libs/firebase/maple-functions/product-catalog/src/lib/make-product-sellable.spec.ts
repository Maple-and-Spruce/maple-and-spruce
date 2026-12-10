import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Product } from '@maple/ts/domain';
import type { FunctionContext } from '@maple/firebase/functions';
import type { SquareSecrets, SquareStrings } from '@maple/firebase/square';

/**
 * makeProductSellable: a draft lives only in Firestore until this puts it in
 * Square, with its stock, and makes it active (#380).
 */

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  update: vi.fn(),
  markInSquare: vi.fn(),
  createItem: vi.fn(),
  setQuantities: vi.fn(),
  findAll: vi.fn(),
  findArtist: vi.fn(),
  listItems: vi.fn(),
  sendPhoto: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  ProductRepository: {
    findById: mocks.findById,
    update: mocks.update,
    markInSquare: mocks.markInSquare,
    findAll: mocks.findAll,
  },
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
  throwNotFound: (entity: string, id: string) => {
    throw new Error(`${entity} not found: ${id}`);
  },
  throwInvalidArgument: (message: string) => {
    throw new Error(message);
  },
}));

vi.mock('./product-photos', () => ({
  sendIdentificationPhotoToSquare: mocks.sendPhoto,
}));

import { makeProductSellable } from './make-product-sellable';

const ctx = {} as FunctionContext;
const secrets = {} as SquareSecrets;
const strings = {} as SquareStrings;

function draft(over: Partial<Product> = {}): Product {
  return {
    id: 'prod-1',
    artistId: 'artist-1',
    status: 'draft',
    squareItemId: '',
    createdAt: new Date('2026-12-01T00:00:00Z'),
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    variants: [
      { id: 'var-s', label: 'Small', sku: 'prd_small001', priceCents: 500, quantity: 20 },
      { id: 'var-m', label: 'Medium', sku: 'prd_medium01', priceCents: 700, quantity: 0 },
    ],
    variantProperties: ['Size'],
    squareCache: {
      name: 'Crochet pumpkin',
      description: 'Hand crocheted',
      syncedAt: new Date('2026-12-01T00:00:00Z'),
    },
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findAll.mockResolvedValue([]);
  mocks.listItems.mockResolvedValue([]);
  mocks.findArtist.mockResolvedValue({ id: 'artist-1', name: 'Test Artist', defaultCommissionRate: 0.3 });
  mocks.createItem.mockResolvedValue({
    squareItemId: 'SQ-ITEM-9',
    squareCatalogVersion: 7,
    variations: [
      { variantId: 'var-s', squareVariationId: 'SQ-VAR-S', sku: 'prd_small001' },
      { variantId: 'var-m', squareVariationId: 'SQ-VAR-M', sku: 'prd_medium01' },
    ],
    squareVariationId: 'SQ-VAR-S',
    sku: 'prd_small001',
  });
  mocks.sendPhoto.mockImplementation(async (p: Product) => p);
  mocks.markInSquare.mockImplementation(async (id: string) => ({
    ...draft(),
    id,
    status: 'active',
    squareItemId: 'SQ-ITEM-9',
  }));
});

describe('makeProductSellable', () => {
  it("gives the new Square item the draft's identification photo", async () => {
    mocks.findById.mockResolvedValue(draft());

    const { product } = await makeProductSellable({ id: 'prod-1' }, ctx, secrets, strings);

    expect(mocks.sendPhoto).toHaveBeenCalledTimes(1);
    expect(mocks.sendPhoto.mock.calls[0][0]).toMatchObject({ squareItemId: 'SQ-ITEM-9' });
    expect(product.squareItemId).toBe('SQ-ITEM-9');
  });

  it('creates the Square item with every variant, keeping the variant ids', async () => {
    mocks.findById.mockResolvedValue(draft());

    await makeProductSellable({ id: 'prod-1' }, ctx, secrets, strings);

    expect(mocks.createItem).toHaveBeenCalledWith({
      name: 'Crochet pumpkin',
      description: 'Hand crocheted',
      variants: [
        { label: 'Small', priceCents: 500, sku: 'prd_small001', variantId: 'var-s' },
        { label: 'Medium', priceCents: 700, sku: 'prd_medium01', variantId: 'var-m' },
      ],
    });
  });

  it('sets stock only for variants that have some', async () => {
    mocks.findById.mockResolvedValue(draft());

    await makeProductSellable({ id: 'prod-1' }, ctx, secrets, strings);

    expect(mocks.setQuantities).toHaveBeenCalledWith([
      { squareVariationId: 'SQ-VAR-S', locationId: 'loc-1', quantity: 20 },
    ]);
  });

  it('records the Square ids and returns the active product', async () => {
    mocks.findById.mockResolvedValue(draft());

    const { product } = await makeProductSellable({ id: 'prod-1' }, ctx, secrets, strings);

    expect(mocks.markInSquare).toHaveBeenCalledWith(
      'prod-1',
      expect.objectContaining({
        squareItemId: 'SQ-ITEM-9',
        squareCatalogVersion: 7,
        squareLocationId: 'loc-1',
      }),
    );
    expect(product.status).toBe('active');
  });

  it("gives each variant a register code from the artist's letter (#381)", async () => {
    mocks.findById.mockResolvedValue(draft());
    mocks.findArtist.mockResolvedValue({ id: 'artist-1', name: 'Test Artist', codeLetter: 'L', defaultCommissionRate: 0.3 });

    await makeProductSellable({ id: 'prod-1' }, ctx, secrets, strings);

    const sent = mocks.createItem.mock.calls[0][0].variants.map((v: { sku: string }) => v.sku);
    expect(sent).toHaveLength(2);
    for (const sku of sent) expect(sku).toMatch(/^L[2-9A-HJ-NP-Z]{2}$/);
    expect(sent[0]).not.toBe(sent[1]);
  });

  it('never hands out a code another item already answers to, in Firestore or Square', async () => {
    mocks.findById.mockResolvedValue(
      draft({ variants: [{ id: 'v', label: 'Regular', sku: '', priceCents: 500, quantity: 1 }] }),
    );
    mocks.findArtist.mockResolvedValue({ id: 'artist-1', name: 'Test Artist', codeLetter: 'L', defaultCommissionRate: 0.3 });
    // Every L code but one is taken: half in Firestore, half in Square.
    const all: string[] = [];
    const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    for (const a of alphabet) for (const b of alphabet) all.push(`L${a}${b}`);
    const free = all.pop() as string;
    mocks.findAll.mockResolvedValue([
      { id: 'other', variants: all.slice(0, 500).map((sku) => ({ sku: sku.toLowerCase() })) },
    ]);
    mocks.listItems.mockResolvedValue([
      {
        id: 'SQ-OTHER',
        type: 'ITEM',
        itemData: { variations: all.slice(500).map((sku) => ({ itemVariationData: { sku } })) },
      },
    ]);

    await makeProductSellable({ id: 'prod-1' }, ctx, secrets, strings);

    expect(mocks.createItem.mock.calls[0][0].variants[0].sku).toBe(free);
  });

  it('refuses a typed SKU another item uses, before writing to Square', async () => {
    mocks.findById.mockResolvedValue(
      draft({ variants: [{ id: 'v', label: 'Regular', sku: 'm7k', priceCents: 500, quantity: 1 }] }),
    );
    mocks.findAll.mockResolvedValue([{ id: 'other', variants: [{ sku: 'M7K' }] }]);

    await expect(
      makeProductSellable({ id: 'prod-1' }, ctx, secrets, strings),
    ).rejects.toThrow('Already in use on another item: M7K');
    expect(mocks.createItem).not.toHaveBeenCalled();
  });

  it('refuses a draft that is missing a price, and writes nothing to Square', async () => {
    mocks.findById.mockResolvedValue(
      draft({
        variants: [{ id: 'v', label: 'Regular', sku: 's', priceCents: 0, quantity: 3 }],
      }),
    );

    await expect(
      makeProductSellable({ id: 'prod-1' }, ctx, secrets, strings),
    ).rejects.toThrow('Missing: A price on every variant');
    expect(mocks.createItem).not.toHaveBeenCalled();
    expect(mocks.markInSquare).not.toHaveBeenCalled();
  });

  it("refuses a draft whose artist has no split yet, and writes nothing to Square", async () => {
    mocks.findById.mockResolvedValue(draft());
    mocks.findArtist.mockResolvedValue({ id: 'artist-1', name: 'New Artist' });

    await expect(
      makeProductSellable({ id: 'prod-1' }, ctx, secrets, strings),
    ).rejects.toThrow("Missing: The artist's commission split");
    expect(mocks.createItem).not.toHaveBeenCalled();
  });

  it('refuses a product that is not a draft', async () => {
    mocks.findById.mockResolvedValue(draft({ status: 'active', squareItemId: 'SQ-1' }));

    await expect(
      makeProductSellable({ id: 'prod-1' }, ctx, secrets, strings),
    ).rejects.toThrow('Only a draft can be made sellable');
    expect(mocks.createItem).not.toHaveBeenCalled();
  });

  it('only flips the status of an older draft that is already in Square', async () => {
    mocks.findById.mockResolvedValue(draft({ squareItemId: 'SQ-OLD' }));
    mocks.update.mockResolvedValue(draft({ squareItemId: 'SQ-OLD', status: 'active' }));

    await makeProductSellable({ id: 'prod-1' }, ctx, secrets, strings);

    expect(mocks.createItem).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith({ id: 'prod-1', status: 'active' });
  });

  it('reports a missing product', async () => {
    mocks.findById.mockResolvedValue(undefined);
    await expect(
      makeProductSellable({ id: 'nope' }, ctx, secrets, strings),
    ).rejects.toThrow('Product not found: nope');
  });
});

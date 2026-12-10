import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Product } from '@maple/ts/domain';
import type { FunctionContext } from '@maple/firebase/functions';
import type { SquareSecrets, SquareStrings } from '@maple/firebase/square';

/**
 * makeProductsSellable (#382): only drafts ready to sell unattended go to
 * Square; a dry run counts; the batch never hands out one code twice.
 */

const mocks = vi.hoisted(() => ({
  findAll: vi.fn(),
  markInSquare: vi.fn(),
  findArtist: vi.fn(),
  findAllArtists: vi.fn(),
  createItem: vi.fn(),
  setQuantities: vi.fn(),
  listItems: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  ProductRepository: { findAll: mocks.findAll, markInSquare: mocks.markInSquare },
  ArtistRepository: { findById: mocks.findArtist, findAll: mocks.findAllArtists },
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
  throwNotFound: (entity: string, id: string) => {
    throw new Error(`${entity} not found: ${id}`);
  },
}));

import { makeProductsSellable } from './make-products-sellable';

const ctx = {} as FunctionContext;
const secrets = {} as SquareSecrets;
const strings = {} as SquareStrings;

function draft(id: string, over: Partial<Product> = {}): Product {
  return {
    id,
    artistId: 'a-1',
    status: 'draft',
    squareItemId: '',
    createdAt: new Date(),
    updatedAt: new Date(),
    variants: [{ id: `v-${id}`, label: 'Regular', sku: 'prd_x', priceCents: 500, quantity: 2 }],
    squareCache: { name: `Item ${id}`, syncedAt: new Date() },
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listItems.mockResolvedValue([]);
  mocks.findArtist.mockResolvedValue({ id: 'a-1', name: 'Test Artist', codeLetter: 'L' });
  mocks.findAllArtists.mockResolvedValue([
    { id: 'a-1', name: 'Test Artist', codeLetter: 'L', defaultCommissionRate: 0.3 },
    { id: 'a-nosplit', name: 'New Artist', codeLetter: 'N' },
  ]);
  mocks.createItem.mockImplementation(async (input: { variants: Array<{ variantId: string; sku: string }> }) => ({
    squareItemId: `SQ-${input.variants[0].variantId}`,
    squareCatalogVersion: 1,
    variations: input.variants.map((v) => ({ variantId: v.variantId, squareVariationId: `SQV-${v.variantId}`, sku: v.sku })),
    squareVariationId: `SQV-${input.variants[0].variantId}`,
    sku: input.variants[0].sku,
  }));
  mocks.markInSquare.mockImplementation(async (id: string) => ({ id, status: 'active' }));
});

describe('makeProductsSellable', () => {
  const products = [
    draft('ready'),
    draft('estimated', { countVerified: false }),
    draft('no-price', { variants: [{ id: 'v', label: 'Regular', sku: '', priceCents: 0, quantity: 1 }] }),
    draft('no-artist', { artistId: '' }),
    // Added before the split was agreed: not sold until it is.
    draft('no-split', { artistId: 'a-nosplit' }),
    // Its own split stands in for the artist's.
    draft('own-split', { artistId: 'a-nosplit', customCommissionRate: 0.25 }),
    draft('active', { status: 'active', squareItemId: 'SQ-OLD' }),
  ];

  it('lists only the drafts ready to sell on a dry run, and touches nothing', async () => {
    mocks.findAll.mockResolvedValue(products);

    const result = await makeProductsSellable({ dryRun: true }, ctx, secrets, strings);

    expect(result.sold).toEqual([
      { productId: 'ready', name: 'Item ready' },
      { productId: 'own-split', name: 'Item own-split' },
    ]);
    expect(mocks.createItem).not.toHaveBeenCalled();
    expect(mocks.listItems).not.toHaveBeenCalled();
  });

  it('puts each ready draft in Square with its stock', async () => {
    mocks.findAll.mockResolvedValue(products);

    const result = await makeProductsSellable({}, ctx, secrets, strings);

    expect(result.sold.map((s) => s.productId)).toEqual(['ready', 'own-split']);
    expect(mocks.createItem).toHaveBeenCalledTimes(2);
    expect(mocks.setQuantities).toHaveBeenCalledWith([
      { squareVariationId: 'SQV-v-ready', locationId: 'loc-1', quantity: 2 },
    ]);
    expect(mocks.markInSquare).toHaveBeenCalledWith('ready', expect.objectContaining({ squareItemId: 'SQ-v-ready' }));
  });

  it('never gives two drafts in one batch the same code', async () => {
    mocks.findAll.mockResolvedValue(Array.from({ length: 30 }, (_, i) => draft(`d${i}`)));

    await makeProductsSellable({}, ctx, secrets, strings);

    const codes = mocks.createItem.mock.calls.map((c) => c[0].variants[0].sku);
    expect(codes).toHaveLength(30);
    expect(new Set(codes).size).toBe(30);
    expect(mocks.listItems).toHaveBeenCalledTimes(1);
  });

  it('refuses a typed code another draft in the batch already has, and sells the rest', async () => {
    mocks.findAll.mockResolvedValue([
      draft('first', { variants: [{ id: 'v1', label: 'Regular', sku: 'L7K', priceCents: 500, quantity: 1 }] }),
      draft('second', { variants: [{ id: 'v2', label: 'Regular', sku: 'l7k', priceCents: 500, quantity: 1 }] }),
    ]);

    const result = await makeProductsSellable({}, ctx, secrets, strings);

    expect(result.sold.map((s) => s.productId)).toEqual(['first']);
    expect(result.failed).toEqual([
      expect.objectContaining({ productId: 'second', message: expect.stringContaining('L7K') }),
    ]);
  });

  it('refuses a code an item already in Square has', async () => {
    mocks.findAll.mockResolvedValue([
      draft('d', { variants: [{ id: 'v', label: 'Regular', sku: 'L7K', priceCents: 500, quantity: 1 }] }),
    ]);
    mocks.listItems.mockResolvedValue([
      { id: 'SQ-X', type: 'ITEM', itemData: { variations: [{ itemVariationData: { sku: 'L7K' } }] } },
    ]);

    const result = await makeProductsSellable({}, ctx, secrets, strings);

    expect(result.failed).toHaveLength(1);
    expect(mocks.createItem).not.toHaveBeenCalled();
  });
});

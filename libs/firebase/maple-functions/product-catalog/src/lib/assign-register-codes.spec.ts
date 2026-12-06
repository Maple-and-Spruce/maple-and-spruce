import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Artist, Product } from '@maple/ts/domain';
import type { FunctionContext } from '@maple/firebase/functions';
import type { SquareSecrets, SquareStrings } from '@maple/firebase/square';

/**
 * assignRegisterCodes (#381): stock already in Square gets codes from its
 * artist's letter, written to Square (what the register searches) and then
 * to Firestore. A dry run only counts.
 */

const mocks = vi.hoisted(() => ({
  findAllProducts: vi.fn(),
  findAllArtists: vi.fn(),
  updateVariants: vi.fn(),
  updateItem: vi.fn(),
  listItems: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  ProductRepository: {
    findAll: mocks.findAllProducts,
    updateVariants: mocks.updateVariants,
  },
  ArtistRepository: { findAll: mocks.findAllArtists, findById: vi.fn() },
}));

vi.mock('@maple/firebase/square', () => ({
  Square: class {
    catalogService = { updateItem: mocks.updateItem, listItems: mocks.listItems };
    locationId = 'loc-1';
  },
}));

vi.mock('@maple/firebase/functions', () => ({
  throwInvalidArgument: (message: string) => {
    throw new Error(message);
  },
}));

import { assignRegisterCodesToProducts } from './assign-register-codes';

const ctx = {} as FunctionContext;
const secrets = {} as SquareSecrets;
const strings = {} as SquareStrings;
const CODE = /^L[2-9A-HJ-NP-Z]{2}$/;

function artist(over: Partial<Artist>): Artist {
  return {
    id: 'artist-l',
    name: 'Letter Artist',
    email: 'letter@example.com',
    status: 'active',
    defaultCommissionRate: 0.3,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  };
}

function product(over: Partial<Product>): Product {
  return {
    id: 'prod-1',
    artistId: 'artist-l',
    status: 'active',
    squareItemId: 'SQ-1',
    createdAt: new Date(),
    updatedAt: new Date(),
    variants: [
      { id: 'v1', label: 'Small', sku: 'prd_aaa', priceCents: 500, quantity: 3, squareVariationId: 'SQV-1' },
      { id: 'v2', label: 'Large', sku: 'LZZ', priceCents: 900, quantity: 1, squareVariationId: 'SQV-2' },
    ],
    squareCache: { name: 'Crochet pumpkin', syncedAt: new Date() },
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findAllArtists.mockResolvedValue([
    artist({ codeLetter: 'L' }),
    artist({ id: 'artist-none', name: 'No Letter Yet' }),
  ]);
  mocks.listItems.mockResolvedValue([]);
  mocks.updateItem.mockResolvedValue({ squareCatalogVersion: 2 });
});

describe('assignRegisterCodes', () => {
  it('counts on a dry run and writes nothing', async () => {
    const products = [
      product({}),
      product({ id: 'prod-2', artistId: 'artist-none' }),
      product({ id: 'prod-3', status: 'draft', squareItemId: '' }),
      product({ id: 'prod-4', status: 'discontinued' }),
      // A lesson rung up at the register: no sticker, so no code, and it is
      // not counted as waiting for a letter either.
      product({ id: 'prod-5', artistId: '', kind: 'service' }),
    ];
    mocks.findAllProducts.mockResolvedValue(products);

    const result = await assignRegisterCodesToProducts({ dryRun: true }, ctx, secrets, strings);

    expect(result.assigned).toEqual([
      { productId: 'prod-1', name: 'Crochet pumpkin', codes: [], variantCount: 1 },
    ]);
    expect(result.needsLetter).toEqual([
      { artistId: 'artist-none', artistName: 'No Letter Yet', productCount: 1 },
    ]);
    expect(mocks.updateItem).not.toHaveBeenCalled();
    expect(mocks.updateVariants).not.toHaveBeenCalled();
    expect(mocks.listItems).not.toHaveBeenCalled();
  });

  it('codes only the uncoded variant, in Square then Firestore', async () => {
    mocks.findAllProducts.mockResolvedValue([product({})]);

    const result = await assignRegisterCodesToProducts({}, ctx, secrets, strings);

    const [code] = result.assigned[0].codes;
    expect(code).toMatch(CODE);
    expect(code).not.toBe('LZZ');
    expect(mocks.updateItem).toHaveBeenCalledWith({
      squareItemId: 'SQ-1',
      variations: [{ squareVariationId: 'SQV-1', sku: code }],
    });
    expect(mocks.updateVariants).toHaveBeenCalledWith('prod-1', [
      expect.objectContaining({ id: 'v1', sku: code }),
      expect.objectContaining({ id: 'v2', sku: 'LZZ' }),
    ]);
  });

  it('never repeats a code across products', async () => {
    mocks.findAllProducts.mockResolvedValue(
      Array.from({ length: 40 }, (_, i) =>
        product({ id: `prod-${i}`, squareItemId: `SQ-${i}` }),
      ),
    );

    const result = await assignRegisterCodesToProducts({}, ctx, secrets, strings);

    const codes = result.assigned.flatMap((a) => a.codes);
    expect(codes).toHaveLength(40);
    expect(new Set(codes).size).toBe(40);
  });

  it('reports a product Square refuses and carries on with the rest', async () => {
    mocks.findAllProducts.mockResolvedValue([
      product({ id: 'prod-bad', squareItemId: 'SQ-BAD' }),
      product({ id: 'prod-ok', squareItemId: 'SQ-OK' }),
    ]);
    mocks.updateItem.mockImplementation(async ({ squareItemId }: { squareItemId: string }) => {
      if (squareItemId === 'SQ-BAD') throw new Error('Catalog variation not found');
      return { squareCatalogVersion: 2 };
    });

    const result = await assignRegisterCodesToProducts({}, ctx, secrets, strings);

    expect(result.failed).toEqual([
      { productId: 'prod-bad', name: 'Crochet pumpkin', message: 'Catalog variation not found' },
    ]);
    expect(result.assigned.map((a) => a.productId)).toEqual(['prod-ok']);
    expect(mocks.updateVariants).toHaveBeenCalledTimes(1);
  });

  it('does not touch Square when nothing is ready', async () => {
    mocks.findAllProducts.mockResolvedValue([product({ artistId: 'artist-none' })]);

    const result = await assignRegisterCodesToProducts({}, ctx, secrets, strings);

    expect(result.assigned).toEqual([]);
    expect(mocks.listItems).not.toHaveBeenCalled();
  });
});

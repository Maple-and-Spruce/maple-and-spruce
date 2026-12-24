import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Product } from '@maple/ts/domain';

/**
 * splitProduct (#382): pieces move from a draft to new drafts, the quantity
 * carried across, and the original goes when nothing is left.
 */

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  create: vi.fn(),
  delete: vi.fn(),
  updateDraftListing: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({ ProductRepository: mocks }));
vi.mock('@maple/firebase/functions', () => ({
  throwInvalidArgument: (message: string) => {
    throw new Error(message);
  },
  throwNotFound: (entity: string, id: string) => {
    throw new Error(`${entity} not found: ${id}`);
  },
}));

import { splitProduct } from './split-product';

const original: Product = {
  id: 'p-rings',
  artistId: 'a-katie',
  categoryId: 'c-ring',
  status: 'draft',
  squareItemId: '',
  etsyIntent: 'yes',
  listingMode: 'grouped',
  countVerified: false,
  importKey: 'w1/RINGS',
  notes: 'Where: window table',
  createdAt: new Date(),
  updatedAt: new Date(),
  variants: [{ id: 'v1', label: 'Regular', sku: 'prd_x', priceCents: 1200, quantity: 9 }],
  squareCache: { name: 'Wire ring', syncedAt: new Date() },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findById.mockResolvedValue(original);
  mocks.create.mockImplementation(async (input: { name: string }) => ({ id: `new-${input.name}`, ...input }));
});

describe('splitProduct', () => {
  it('creates a draft per part, keeping the maker, notes and import key', async () => {
    await splitProduct({
      id: 'p-rings',
      parts: [
        { name: 'Wire ring, labradorite', quantity: 4, materials: ['labradorite'] },
        { name: 'Wire ring, amethyst', quantity: 1, priceCents: 1500 },
      ],
    });

    expect(mocks.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        status: 'draft',
        artistId: 'a-katie',
        categoryId: 'c-ring',
        priceCents: 1200,
        quantity: 4,
        listingMode: 'grouped',
        materials: ['labradorite'],
        importKey: 'w1/RINGS',
        notes: 'Where: window table',
        countVerified: false,
        etsyIntent: 'yes',
      }),
      null,
    );
    // A single piece is its own listing.
    expect(mocks.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ priceCents: 1500, quantity: 1, listingMode: 'individual' }),
      null,
    );
  });

  it('leaves the rest on the original', async () => {
    await splitProduct({ id: 'p-rings', parts: [{ name: 'A', quantity: 4 }] });

    expect(mocks.updateDraftListing).toHaveBeenCalledWith('p-rings', {
      variants: [expect.objectContaining({ id: 'v1', quantity: 5 })],
    });
    expect(mocks.delete).not.toHaveBeenCalled();
  });

  it('removes the original when the parts take everything', async () => {
    const result = await splitProduct({
      id: 'p-rings',
      parts: [{ name: 'A', quantity: 5 }, { name: 'B', quantity: 4 }],
    });

    expect(mocks.delete).toHaveBeenCalledWith('p-rings');
    expect(result.remaining).toBeNull();
  });

  it('writes nothing when the split does not add up', async () => {
    await expect(
      splitProduct({ id: 'p-rings', parts: [{ name: 'A', quantity: 10 }] }),
    ).rejects.toThrow('The parts add up to 10, but there are only 9.');
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('refuses a product already in Square', async () => {
    mocks.findById.mockResolvedValue({ ...original, status: 'active', squareItemId: 'SQ-1' });
    await expect(
      splitProduct({ id: 'p-rings', parts: [{ name: 'A', quantity: 1 }] }),
    ).rejects.toThrow(/Only a draft/);
  });

  it('reports a missing product', async () => {
    mocks.findById.mockResolvedValue(undefined);
    await expect(splitProduct({ id: 'nope', parts: [] })).rejects.toThrow('Product not found: nope');
  });
});

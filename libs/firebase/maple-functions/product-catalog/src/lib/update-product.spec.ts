import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Product } from '@maple/ts/domain';
import type { FunctionContext } from '@maple/firebase/functions';
import type { SquareSecrets, SquareStrings } from '@maple/firebase/square';

/**
 * updateProduct: the Square-owned fields go to Square first, then the
 * Firestore cache.
 *
 * The case that matters is a record whose cached `squareCatalogVersion` has
 * fallen behind Square's. Square moves an item's version without us writing to
 * it, and on dev that is the state of a product by its first edit, so every
 * name or description edit used to fail with "Catalog version mismatch".
 */

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  update: vi.fn(),
  updateSquareCache: vi.fn(),
  updateVariants: vi.fn(),
  updateCachedQuantity: vi.fn(),
  updateDraftListing: vi.fn(),
  updateItem: vi.fn(),
  setQuantity: vi.fn(),
  setQuantities: vi.fn(),
  findAll: vi.fn(),
  listItems: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  ProductRepository: {
    findById: mocks.findById,
    update: mocks.update,
    updateSquareCache: mocks.updateSquareCache,
    updateVariants: mocks.updateVariants,
    updateCachedQuantity: mocks.updateCachedQuantity,
    updateDraftListing: mocks.updateDraftListing,
    findAll: mocks.findAll,
  },
  ArtistRepository: { findById: vi.fn() },
}));

vi.mock('@maple/firebase/square', () => ({
  Square: class {
    catalogService = { updateItem: mocks.updateItem, listItems: mocks.listItems };
    inventoryService = {
      setQuantity: mocks.setQuantity,
      setQuantities: mocks.setQuantities,
    };
    locationId = 'loc-default';
  },
}));

vi.mock('@maple/firebase/functions', () => ({
  throwNotFound: (entity: string, id: string) => {
    throw new Error(`${entity} not found: ${id}`);
  },
  throwInvalidArgument: (message: string) => {
    throw new Error(message);
  },
  throwValidationError: (errors: Record<string, string[]>) => {
    throw new Error(`Validation failed: ${JSON.stringify(errors)}`);
  },
}));

import { updateProduct } from './update-product';

const context = {} as FunctionContext;
const secrets = {} as SquareSecrets;
const strings = {} as SquareStrings;

function makeProduct(over: Partial<Product> = {}): Product {
  return {
    id: 'prod-1',
    artistId: 'artist-1',
    status: 'active',
    squareItemId: 'SQ-ITEM-1',
    squareVariationId: 'SQ-VAR-1',
    squareCatalogVersion: 100,
    squareLocationId: 'loc-1',
    createdAt: new Date('2026-10-01T00:00:00Z'),
    updatedAt: new Date('2026-10-01T00:00:00Z'),
    variants: [
      {
        id: 'var-1',
        label: 'Regular',
        sku: 'prd_test0001',
        priceCents: 4500,
        quantity: 3,
        squareVariationId: 'SQ-VAR-1',
      },
    ],
    squareCache: {
      name: 'Glazed Mug',
      description: 'A mug.',
      syncedAt: new Date('2026-10-01T00:00:00Z'),
    },
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.update.mockImplementation(async (data: { id: string }) =>
    makeProduct({ id: data.id }),
  );
  mocks.updateItem.mockResolvedValue({ squareCatalogVersion: 205 });
  mocks.findAll.mockResolvedValue([]);
  mocks.listItems.mockResolvedValue([]);
});

describe('updateProduct: name and description', () => {
  it('renames without handing Square the cached version, then catches the record up', async () => {
    mocks.findById.mockResolvedValue(makeProduct({ squareCatalogVersion: 100 }));

    await updateProduct({ id: 'prod-1', name: 'Speckled Mug' }, context, secrets, strings);

    expect(mocks.updateItem).toHaveBeenCalledTimes(1);
    const sent = mocks.updateItem.mock.calls[0][0];
    expect(sent).toEqual({
      squareItemId: 'SQ-ITEM-1',
      name: 'Speckled Mug',
      description: undefined,
      variations: undefined,
    });
    expect(sent).not.toHaveProperty('squareCatalogVersion');

    // The version Square just wrote replaces the stale one on the record.
    expect(mocks.updateSquareCache).toHaveBeenCalledWith(
      'prod-1',
      { name: 'Speckled Mug', description: 'A mug.' },
      205,
    );
  });

  it('updates a product that has no cached version at all', async () => {
    mocks.findById.mockResolvedValue(
      makeProduct({ squareCatalogVersion: undefined }),
    );

    await updateProduct(
      { id: 'prod-1', description: 'A bigger mug.' },
      context,
      secrets,
      strings,
    );

    expect(mocks.updateItem).toHaveBeenCalledTimes(1);
    expect(mocks.updateSquareCache).toHaveBeenCalledWith(
      'prod-1',
      { name: 'Glazed Mug', description: 'A bigger mug.' },
      205,
    );
  });

  it('still refuses a product with no Square item to write to', async () => {
    mocks.findById.mockResolvedValue(
      makeProduct({ squareItemId: '' as unknown as string }),
    );

    await expect(
      updateProduct({ id: 'prod-1', name: 'Speckled Mug' }, context, secrets, strings),
    ).rejects.toThrow(/missing Square IDs/);
    expect(mocks.updateItem).not.toHaveBeenCalled();
  });

  it('leaves the cache alone when Square refuses the write', async () => {
    mocks.findById.mockResolvedValue(makeProduct());
    mocks.updateItem.mockRejectedValue(new Error('Square API error: VERSION_MISMATCH'));

    await expect(
      updateProduct({ id: 'prod-1', name: 'Speckled Mug' }, context, secrets, strings),
    ).rejects.toThrow(/VERSION_MISMATCH/);
    expect(mocks.updateSquareCache).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });
});

describe('updateProduct: other paths', () => {
  it('a quantity-only edit never touches the catalog', async () => {
    mocks.findById.mockResolvedValue(makeProduct());

    await updateProduct({ id: 'prod-1', quantity: 7 }, context, secrets, strings);

    expect(mocks.updateItem).not.toHaveBeenCalled();
    expect(mocks.setQuantity).toHaveBeenCalledWith({
      squareVariationId: 'SQ-VAR-1',
      locationId: 'loc-1',
      quantity: 7,
    });
    expect(mocks.updateCachedQuantity).toHaveBeenCalledWith('prod-1', 7);
  });

  it('a Firestore-only edit never calls Square', async () => {
    mocks.findById.mockResolvedValue(makeProduct());

    await updateProduct({ id: 'prod-1', status: 'draft' }, context, secrets, strings);

    expect(mocks.updateItem).not.toHaveBeenCalled();
    expect(mocks.setQuantity).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'prod-1', status: 'draft' }),
    );
  });

  it('throws not-found for an unknown product', async () => {
    mocks.findById.mockResolvedValue(undefined);

    await expect(
      updateProduct({ id: 'missing', name: 'X' }, context, secrets, strings),
    ).rejects.toThrow(/Product not found: missing/);
  });
});

describe('updateProduct: a draft that is not in Square yet', () => {
  const draft = () =>
    makeProduct({
      status: 'draft',
      squareItemId: '',
      squareVariationId: undefined,
      squareCatalogVersion: undefined,
      variants: [
        { id: 'var-1', label: 'Regular', sku: 'prd_test0001', priceCents: 0, quantity: 10 },
      ],
    });

  it('keeps name, price and stock in Firestore and never calls Square', async () => {
    mocks.findById.mockResolvedValue(draft());

    await updateProduct(
      { id: 'prod-1', name: 'Speckled Mug', priceCents: 4000, quantity: 8 },
      context,
      secrets,
      strings,
    );

    expect(mocks.updateItem).not.toHaveBeenCalled();
    expect(mocks.setQuantity).not.toHaveBeenCalled();
    expect(mocks.setQuantities).not.toHaveBeenCalled();
    expect(mocks.updateDraftListing).toHaveBeenCalledWith('prod-1', {
      name: 'Speckled Mug',
      description: undefined,
      variants: [
        { id: 'var-1', label: 'Regular', sku: 'prd_test0001', priceCents: 4000, quantity: 8 },
      ],
    });
  });

  it('keeps variant ids by label when the variants are replaced', async () => {
    mocks.findById.mockResolvedValue(draft());

    await updateProduct(
      {
        id: 'prod-1',
        variants: [
          { label: 'Regular', priceCents: 500, quantity: 4 },
          { label: 'Large', priceCents: 900, quantity: 1 },
        ],
      },
      context,
      secrets,
      strings,
    );

    const sent = mocks.updateDraftListing.mock.calls[0][1].variants;
    expect(sent[0]).toMatchObject({ id: 'var-1', label: 'Regular', sku: 'prd_test0001' });
    expect(sent[1].id).toMatch(/^var_/);
    expect(sent[1]).toMatchObject({ label: 'Large', priceCents: 900, quantity: 1 });
  });

  it('refuses to make a draft active by editing: that is Make sellable', async () => {
    mocks.findById.mockResolvedValue(draft());

    await expect(
      updateProduct({ id: 'prod-1', status: 'active' }, context, secrets, strings),
    ).rejects.toThrow('Make sellable');
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('saves the listing workflow fields', async () => {
    mocks.findById.mockResolvedValue(draft());

    await updateProduct(
      {
        id: 'prod-1',
        etsyIntent: 'no',
        listingMode: 'grouped',
        countVerified: false,
      },
      context,
      secrets,
      strings,
    );

    expect(mocks.updateDraftListing).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'prod-1',
        etsyIntent: 'no',
        listingMode: 'grouped',
        countVerified: false,
      }),
    );
  });
});

describe('updateProduct: listing workflow fields on a product in Square', () => {
  it('writes them to Firestore without touching Square', async () => {
    mocks.findById.mockResolvedValue(makeProduct());

    await updateProduct(
      { id: 'prod-1', etsyIntent: 'yes', dimensions: '4 in tall', materials: ['stoneware'] },
      context,
      secrets,
      strings,
    );

    expect(mocks.updateItem).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        etsyIntent: 'yes',
        dimensions: '4 in tall',
        materials: ['stoneware'],
      }),
    );
  });

  it('accepts a save with Size left blank, which the callable sends as null', async () => {
    mocks.findById.mockResolvedValue(makeProduct());

    await expect(
      updateProduct(
        { id: 'prod-1', quantity: 9, dimensions: null } as never,
        context,
        secrets,
        strings,
      ),
    ).resolves.toBeDefined();
  });
});

describe('updateProduct: register codes typed by hand (#381)', () => {
  const regular = (sku: string) => ({ label: 'Regular', priceCents: 4500, quantity: 3, sku });

  it('stores a typed code upper-cased, in Square and Firestore', async () => {
    mocks.findById.mockResolvedValue(makeProduct());

    await updateProduct({ id: 'prod-1', variants: [regular('l7k')] }, context, secrets, strings);

    expect(mocks.updateItem).toHaveBeenCalledWith(
      expect.objectContaining({
        variations: [expect.objectContaining({ squareVariationId: 'SQ-VAR-1', sku: 'L7K' })],
      }),
    );
    expect(mocks.updateVariants).toHaveBeenCalledWith('prod-1', [
      expect.objectContaining({ sku: 'L7K' }),
    ]);
  });

  it('refuses a code another product has in Firestore, before writing to Square', async () => {
    mocks.findById.mockResolvedValue(makeProduct());
    mocks.findAll.mockResolvedValue([
      makeProduct(),
      makeProduct({ id: 'prod-2', variants: [{ ...makeProduct().variants[0], sku: 'L7K' }] }),
    ]);

    await expect(
      updateProduct({ id: 'prod-1', variants: [regular('l7k')] }, context, secrets, strings),
    ).rejects.toThrow('Already in use on another item: L7K');
    expect(mocks.updateItem).not.toHaveBeenCalled();
  });

  it('refuses a code on an item made in the Square dashboard, but not on its own item', async () => {
    mocks.findById.mockResolvedValue(makeProduct());
    mocks.listItems.mockResolvedValue([
      { id: 'SQ-ITEM-1', type: 'ITEM', itemData: { variations: [{ itemVariationData: { sku: 'M22' } }] } },
      { id: 'SQ-OTHER', type: 'ITEM', itemData: { variations: [{ itemVariationData: { sku: 'L7K' } }] } },
    ]);

    await expect(
      updateProduct({ id: 'prod-1', variants: [regular('L7K')] }, context, secrets, strings),
    ).rejects.toThrow('L7K');

    await expect(
      updateProduct({ id: 'prod-1', variants: [regular('M22')] }, context, secrets, strings),
    ).resolves.toBeDefined();
  });

  it('does not read every SKU when the SKU did not change', async () => {
    mocks.findById.mockResolvedValue(makeProduct({ variants: [{ ...makeProduct().variants[0], sku: 'L7K' }] }));

    await updateProduct({ id: 'prod-1', variants: [regular('l7k')] }, context, secrets, strings);

    expect(mocks.findAll).not.toHaveBeenCalled();
    expect(mocks.listItems).not.toHaveBeenCalled();
  });

  it('checks a draft outside Square against Firestore only', async () => {
    mocks.findById.mockResolvedValue(makeProduct({ status: 'draft', squareItemId: '' }));
    mocks.findAll.mockResolvedValue([
      makeProduct({ id: 'prod-2', variants: [{ ...makeProduct().variants[0], sku: 'L7K' }] }),
    ]);

    await expect(
      updateProduct({ id: 'prod-1', variants: [regular('L7K')] }, context, secrets, strings),
    ).rejects.toThrow('L7K');
    expect(mocks.listItems).not.toHaveBeenCalled();
  });
});

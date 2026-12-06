import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ImportProductInput } from '@maple/ts/domain';

/**
 * importProducts (#382): drafts only, a row already imported is skipped, and a
 * bad row is reported without stopping the rest.
 */

const mocks = vi.hoisted(() => ({ findAll: vi.fn(), create: vi.fn() }));

vi.mock('@maple/firebase/database', () => ({
  ProductRepository: { findAll: mocks.findAll, create: mocks.create },
}));
vi.mock('@maple/firebase/functions', () => ({
  throwInvalidArgument: (message: string) => {
    throw new Error(message);
  },
}));

import { importProducts, MAX_IMPORT_ROWS } from './import-products';

const row = (over: Partial<ImportProductInput> = {}): ImportProductInput => ({
  importKey: 'w1/RING',
  name: 'Wire ring',
  artistId: 'a-1',
  priceCents: 1200,
  quantity: 3,
  countVerified: true,
  listingMode: 'grouped',
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findAll.mockResolvedValue([]);
  mocks.create.mockImplementation(async (input: { importKey: string }) => ({
    id: `p-${input.importKey}`,
    ...input,
  }));
});

describe('importProducts', () => {
  it('creates every row as a draft, outside Square, with its import key', async () => {
    const result = await importProducts({ products: [row()] });

    expect(result.created).toHaveLength(1);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'draft',
        importKey: 'w1/RING',
        etsyIntent: 'undecided',
        countVerified: true,
      }),
      null,
    );
  });

  it('skips a row a product already carries, and a repeat within the request', async () => {
    mocks.findAll.mockResolvedValue([{ id: 'old', importKey: 'w1/OLD' }]);

    const result = await importProducts({
      products: [row({ importKey: 'w1/OLD' }), row(), row()],
    });

    expect(result.skipped).toEqual(['w1/OLD', 'w1/RING']);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('accepts a draft with no maker or price yet', async () => {
    const result = await importProducts({ products: [row({ artistId: '', priceCents: 0 })] });
    expect(result.invalid).toEqual([]);
    expect(result.created).toHaveLength(1);
  });

  it('reports a bad row and carries on', async () => {
    const result = await importProducts({
      products: [row({ importKey: 'w1/BAD', name: '' }), row({ importKey: '' }), row()],
    });

    expect(result.invalid.map((i) => i.importKey)).toEqual(['w1/BAD', '']);
    expect(result.invalid[0].message).toMatch(/name/i);
    expect(result.created).toHaveLength(1);
  });

  it('refuses an empty or oversized request', async () => {
    await expect(importProducts({ products: [] })).rejects.toThrow('Nothing to import.');
    const many = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => row({ importKey: `k${i}` }));
    await expect(importProducts({ products: many })).rejects.toThrow(/At most/);
  });
});

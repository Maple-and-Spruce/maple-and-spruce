import { describe, it, expect } from 'vitest';
import {
  ETSY_MIN_DESCRIPTION_LENGTH,
  getEtsyReadiness,
  getSellableGaps,
  isReadyToSell,
} from './product-readiness';
import { isCacheStale, isInSquare, type Product } from './product';

function product(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prod-1',
    artistId: 'artist-1',
    status: 'active',
    createdAt: new Date('2026-12-01T12:00:00Z'),
    updatedAt: new Date('2026-12-01T12:00:00Z'),
    variants: [
      { id: 'var_1', label: 'Regular', sku: 'prd_abc', priceCents: 2500, quantity: 1 },
    ],
    squareItemId: 'sq-item-1',
    squareCache: {
      name: 'Micro macrame necklace, labradorite teardrop',
      description: 'x'.repeat(ETSY_MIN_DESCRIPTION_LENGTH),
      imageUrl: 'https://example.com/img.jpg',
      syncedAt: new Date('2026-12-01T12:00:00Z'),
    },
    materials: ['labradorite', 'waxed cord'],
    dimensions: '18 in cord',
    ...overrides,
  };
}

const templates = { taxonomyId: 1234, shippingProfileId: 99 };

describe('isInSquare', () => {
  it('is false for a draft with no Square item', () => {
    expect(isInSquare(product({ squareItemId: '' }))).toBe(false);
  });

  it('is true once the product has a Square item', () => {
    expect(isInSquare(product())).toBe(true);
  });
});

describe('isCacheStale', () => {
  it('never reports a draft as stale: there is nothing in Square to refresh from', () => {
    const old = new Date('2020-01-01T00:00:00Z');
    const draft = product({
      status: 'draft',
      squareItemId: '',
      squareCache: { name: 'A draft', syncedAt: old },
    });
    expect(isCacheStale(draft)).toBe(false);
  });
});

const withSplit = { defaultCommissionRate: 0.3 };

describe('getSellableGaps', () => {
  it("needs the artist's split, from the artist or the product", () => {
    const labels = (gaps: ReturnType<typeof getSellableGaps>) => gaps.map((g) => g.key);
    expect(labels(getSellableGaps(product(), {}))).toEqual(['split']);
    // Left out, the artist's split counts as unknown.
    expect(labels(getSellableGaps(product()))).toEqual(['split']);
    expect(getSellableGaps(product({ customCommissionRate: 0.25 }), {})).toEqual([]);
    // A null that came through a callable is no split at all.
    const noRate = null as unknown as number;
    expect(labels(getSellableGaps(product(), { defaultCommissionRate: noRate }))).toEqual([
      'split',
    ]);
    expect(
      labels(getSellableGaps(product({ customCommissionRate: noRate }), {}))
    ).toEqual(['split']);
    // No artist at all: "An artist" says it, not a second gap.
    expect(labels(getSellableGaps(product({ artistId: '' }), {}))).toEqual(['artist']);
  });

  it('is empty for a complete product', () => {
    expect(getSellableGaps(product(), withSplit)).toEqual([]);
  });

  it('names every missing piece', () => {
    const gaps = getSellableGaps(
      product({
        artistId: '',
        squareCache: { name: '  ', syncedAt: new Date() },
        variants: [
          { id: 'v1', label: 'Small', sku: 's', priceCents: 500, quantity: 0 },
          { id: 'v2', label: 'Large', sku: 'l', priceCents: 0, quantity: 0 },
        ],
      })
    ).map((g) => g.key);
    expect(gaps).toEqual(['name', 'artist', 'price', 'quantity']);
  });

  it('never lets a service rung up at the register be made sellable', () => {
    expect(getSellableGaps(product({ kind: 'service' }), withSplit).map((g) => g.key)).toEqual([
      'stock',
    ]);
  });

  it('counts stock across variants', () => {
    const gaps = getSellableGaps(
      product({
        variants: [
          { id: 'v1', label: 'Small', sku: 's', priceCents: 500, quantity: 0 },
          { id: 'v2', label: 'Large', sku: 'l', priceCents: 700, quantity: 2 },
        ],
      }),
      withSplit
    );
    expect(gaps).toEqual([]);
  });
});

describe('getEtsyReadiness', () => {
  it('is ready when every check is met', () => {
    const r = getEtsyReadiness(product(), templates);
    expect(r.ready).toBe(true);
    expect(r.metCount).toBe(r.checks.length);
  });

  it('is not ready for a draft that is not in the store yet', () => {
    const r = getEtsyReadiness(
      product({ status: 'draft', squareItemId: '' }),
      templates
    );
    expect(r.ready).toBe(false);
    expect(r.checks.find((c) => c.key === 'inStore')?.met).toBe(false);
  });

  it('reports what is missing', () => {
    const r = getEtsyReadiness(
      product({
        squareCache: { name: 'Bare', description: 'short', syncedAt: new Date() },
        materials: undefined,
        dimensions: undefined,
      }),
      {}
    );
    const missing = r.checks.filter((c) => !c.met).map((c) => c.key);
    expect(missing).toEqual([
      'photo',
      'description',
      'materials',
      'dimensions',
      'taxonomy',
      'shipping',
    ]);
    expect(r.metCount).toBe(1);
  });

  it('takes materials from the template when the product has none', () => {
    const r = getEtsyReadiness(product({ materials: undefined }), {
      ...templates,
      materials: ['copper'],
    });
    expect(r.checks.find((c) => c.key === 'materials')?.met).toBe(true);
  });

  it('asks a one-of-a-kind piece to have a quantity of exactly 1', () => {
    const many = product({
      listingMode: 'individual',
      variants: [{ id: 'v', label: 'Regular', sku: 's', priceCents: 2500, quantity: 3 }],
    });
    const r = getEtsyReadiness(many, templates);
    expect(r.checks.find((c) => c.key === 'singlePiece')?.met).toBe(false);
    expect(r.ready).toBe(false);
  });

  it('does not ask a grouped product for a single piece', () => {
    const grouped = product({
      listingMode: 'grouped',
      variants: [{ id: 'v', label: 'Regular', sku: 's', priceCents: 1200, quantity: 9 }],
    });
    const r = getEtsyReadiness(grouped, templates);
    expect(r.checks.some((c) => c.key === 'singlePiece')).toBe(false);
    expect(r.ready).toBe(true);
  });
});

describe('isReadyToSell', () => {
  const draft = (over: Partial<Product> = {}) =>
    product({ status: 'draft', squareItemId: '', ...over });

  it('takes a complete draft whose count was made by hand', () => {
    expect(isReadyToSell(draft(), withSplit)).toBe(true);
    expect(isReadyToSell(draft({ countVerified: true }), withSplit)).toBe(true);
  });

  it('leaves an estimated count, a gap, or anything already in Square', () => {
    expect(isReadyToSell(draft({ countVerified: false }))).toBe(false);
    expect(isReadyToSell(draft({ artistId: '' }))).toBe(false);
    expect(isReadyToSell(product())).toBe(false);
  });

  it('never takes a service rung up at the register, however complete', () => {
    expect(isReadyToSell(draft({ kind: 'service' }))).toBe(false);
  });
});

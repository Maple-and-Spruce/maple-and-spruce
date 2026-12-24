import { describe, it, expect } from 'vitest';
import {
  countByStage,
  etsyDefaultsFor,
  etsyMaterialsFor,
  getProductStage,
  indexEtsyTemplates,
} from './product-pipeline';
import { getEtsyReadiness } from './product-readiness';
import type { EtsyArtistTemplate, EtsyCategoryTemplate } from './etsy';
import type { Product } from './product';

type StageFields = Pick<Product, 'status' | 'squareItemId' | 'etsyIntent' | 'etsyListingId'>;

const p = (over: Partial<StageFields> = {}): StageFields => ({
  status: 'active',
  squareItemId: 'sq-1',
  ...over,
});

describe('getProductStage', () => {
  it('a draft not in Square is a draft, whatever its Etsy decision', () => {
    expect(getProductStage(p({ status: 'draft', squareItemId: '', etsyIntent: 'yes' }))).toBe('draft');
  });

  it('a product in Square with no decision is in store', () => {
    expect(getProductStage(p())).toBe('inStore');
    expect(getProductStage(p({ etsyIntent: 'undecided' }))).toBe('inStore');
  });

  it('the Etsy decision moves a product in store on', () => {
    expect(getProductStage(p({ etsyIntent: 'yes' }))).toBe('etsyCandidate');
    expect(getProductStage(p({ etsyIntent: 'no' }))).toBe('etsyNo');
  });

  it('a product with an Etsy listing is on Etsy, whatever the decision says', () => {
    expect(getProductStage(p({ etsyListingId: '123', etsyIntent: 'no' }))).toBe('onEtsy');
  });

  it('a discontinued product is out of the pipeline', () => {
    expect(getProductStage(p({ status: 'discontinued' }))).toBeUndefined();
  });
});

describe('countByStage', () => {
  it('counts each stage and leaves discontinued products out', () => {
    expect(
      countByStage([
        p({ status: 'draft', squareItemId: '' }),
        p(),
        p({ etsyIntent: 'yes' }),
        p({ etsyIntent: 'yes' }),
        p({ etsyListingId: '9' }),
        p({ etsyIntent: 'no' }),
        p({ status: 'discontinued' }),
      ])
    ).toEqual({ draft: 1, inStore: 1, etsyCandidate: 2, onEtsy: 1, etsyNo: 1 });
  });
});

describe('etsyDefaultsFor', () => {
  const category: EtsyCategoryTemplate = {
    id: 'cat-jewelry',
    categoryName: 'Jewelry',
    taxonomyId: 1234,
    materials: ['brass'],
    updatedAt: new Date('2026-12-01T00:00:00Z'),
  };
  const artist: EtsyArtistTemplate = {
    id: 'artist-1',
    artistName: 'Test Artist',
    shippingProfileId: 77,
    updatedAt: new Date('2026-12-01T00:00:00Z'),
  };
  const index = indexEtsyTemplates([category], [artist]);

  it("merges the product's category and artist templates", () => {
    const d = etsyDefaultsFor({ categoryId: 'cat-jewelry', artistId: 'artist-1' }, index);
    expect(d.taxonomyId).toBe(1234);
    expect(d.shippingProfileId).toBe(77);
  });

  it('gives empty defaults when the product has no templates', () => {
    const d = etsyDefaultsFor({ categoryId: 'cat-other', artistId: 'artist-2' }, index);
    expect(d.taxonomyId).toBeUndefined();
    expect(d.shippingProfileId).toBeUndefined();
  });
});

describe('etsyMaterialsFor', () => {
  it("prefers the product's own materials", () => {
    expect(etsyMaterialsFor({ materials: ['labradorite'] }, { materials: ['brass'] })).toEqual([
      'labradorite',
    ]);
  });

  it('falls back to the templates when the product has none, or an empty list', () => {
    expect(etsyMaterialsFor({}, { materials: ['brass'] })).toEqual(['brass']);
    expect(etsyMaterialsFor({ materials: [] }, { materials: ['brass'] })).toEqual(['brass']);
  });

  it('counts template materials on the checklist when the product list is empty', () => {
    const readiness = getEtsyReadiness(
      {
        status: 'active',
        squareItemId: 'sq-1',
        squareCache: { name: 'Ring', syncedAt: new Date() },
        variants: [{ id: 'v', label: 'Regular', sku: 'L7K', priceCents: 100, quantity: 1 }],
        materials: [],
      },
      { materials: ['brass'] }
    );
    expect(readiness.checks.find((c) => c.key === 'materials')?.met).toBe(true);
  });
});

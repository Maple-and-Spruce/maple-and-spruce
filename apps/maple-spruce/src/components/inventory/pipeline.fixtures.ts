/**
 * Products at each pipeline stage (#383), for the pipeline stories.
 * Invented names only.
 */
import {
  mockProduct,
  mockProductDraftIncomplete,
  mockProductDraftReadyToSell,
} from '@maple/react/storybook-fixtures';
import { indexEtsyTemplates, type Product } from '@maple/ts/domain';

const longDescription =
  'Hand-thrown stoneware vase with a sage green glaze, made in small batches. ' +
  'Each one is a little different, with its own drips and speckles in the glaze. ' +
  'Holds water; wash by hand.';

/** In store, no Etsy decision yet. */
export const inStoreProduct: Product = {
  ...mockProduct,
  id: 'pipe-store',
  etsyIntent: 'undecided',
  squareCache: { ...mockProduct.squareCache, name: 'Sage Vase' },
};

/** An Etsy candidate with gaps: no size, short description. */
export const candidateIncomplete: Product = {
  ...mockProduct,
  id: 'pipe-cand-gaps',
  etsyIntent: 'yes',
  materials: ['stoneware'],
  squareCache: {
    ...mockProduct.squareCache,
    name: 'Speckled Mug',
    description: 'A mug.',
  },
};

/** An Etsy candidate with everything the checklist wants. */
export const candidateReady: Product = {
  ...mockProduct,
  id: 'pipe-cand-ready',
  etsyIntent: 'yes',
  materials: ['stoneware'],
  dimensions: '8 in tall',
  squareCache: { ...mockProduct.squareCache, name: 'Tall Vase', description: longDescription },
};

export const onEtsyProduct: Product = {
  ...mockProduct,
  id: 'pipe-etsy',
  etsyIntent: 'yes',
  etsyListingId: '123456',
  squareCache: { ...mockProduct.squareCache, name: 'Listed Bowl' },
};

export const etsyNoProduct: Product = {
  ...mockProduct,
  id: 'pipe-no',
  etsyIntent: 'no',
  squareCache: { ...mockProduct.squareCache, name: 'Bulk Earrings' },
};

/** In store but counted by eye. */
export const estimatedInStore: Product = {
  ...inStoreProduct,
  id: 'pipe-estimate',
  countVerified: false,
  squareCache: { ...mockProduct.squareCache, name: 'Felt Mice' },
};

export const pipelineProducts: Product[] = [
  mockProductDraftReadyToSell,
  mockProductDraftIncomplete,
  inStoreProduct,
  estimatedInStore,
  candidateIncomplete,
  candidateReady,
  onEtsyProduct,
  etsyNoProduct,
];

/** Templates giving every product in category cat-001 a taxonomy and shipping profile. */
export const pipelineTemplates = indexEtsyTemplates(
  [
    {
      id: mockProduct.categoryId as string,
      categoryName: 'Pottery',
      taxonomyId: 1234,
      shippingProfileId: 77,
      updatedAt: new Date('2026-12-01T00:00:00Z'),
    },
  ],
  []
);

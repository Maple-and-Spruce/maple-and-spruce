/**
 * The inventory pipeline (#383): which stage a product is at.
 *
 *   Draft → In store → Etsy candidate → On Etsy
 *                    ↘ Etsy: no
 *
 * A draft is not in Square yet. Once it sells in the store, the Etsy decision
 * moves it on: `yes` makes it a candidate (the checklist decides when it can
 * be pushed), `no` sets it aside, and undecided leaves it in the store. A product
 * with an Etsy listing is on Etsy whatever the decision says. Discontinued
 * products are out of the pipeline.
 *
 * @see #379 (inventory pipeline epic)
 */
import {
  mergeEtsyTemplates,
  type EtsyArtistTemplate,
  type EtsyCategoryTemplate,
  type EtsyListingDefaults,
} from './etsy';
import { isInSquare, type Product } from './product';

export type ProductStage = 'draft' | 'inStore' | 'etsyCandidate' | 'onEtsy' | 'etsyNo';

/** In the order the tabs show them. */
export const PRODUCT_STAGES: readonly ProductStage[] = [
  'draft',
  'inStore',
  'etsyCandidate',
  'onEtsy',
  'etsyNo',
];

export const PRODUCT_STAGE_LABELS: Record<ProductStage, string> = {
  draft: 'Draft',
  inStore: 'In store',
  etsyCandidate: 'Etsy candidates',
  onEtsy: 'On Etsy',
  etsyNo: 'Etsy: no',
};

/** The product's stage, or undefined for a discontinued product. */
export function getProductStage(
  product: Pick<Product, 'status' | 'squareItemId' | 'etsyIntent' | 'etsyListingId'>
): ProductStage | undefined {
  if (product.status === 'discontinued') return undefined;
  if (product.etsyListingId) return 'onEtsy';
  if (product.status === 'draft' && !isInSquare(product)) return 'draft';
  if (product.etsyIntent === 'yes') return 'etsyCandidate';
  if (product.etsyIntent === 'no') return 'etsyNo';
  return 'inStore';
}

/** How many products are at each stage. */
export function countByStage(
  products: Array<Pick<Product, 'status' | 'squareItemId' | 'etsyIntent' | 'etsyListingId'>>
): Record<ProductStage, number> {
  const counts: Record<ProductStage, number> = {
    draft: 0,
    inStore: 0,
    etsyCandidate: 0,
    onEtsy: 0,
    etsyNo: 0,
  };
  for (const p of products) {
    const stage = getProductStage(p);
    if (stage) counts[stage]++;
  }
  return counts;
}

/** The Etsy templates by id, as the pipeline loads them all at once. */
export interface EtsyTemplateIndex {
  categories: Map<string, EtsyCategoryTemplate>;
  artists: Map<string, EtsyArtistTemplate>;
}

export function indexEtsyTemplates(
  categoryTemplates: EtsyCategoryTemplate[],
  artistTemplates: EtsyArtistTemplate[]
): EtsyTemplateIndex {
  return {
    categories: new Map(categoryTemplates.map((t) => [t.id, t])),
    artists: new Map(artistTemplates.map((t) => [t.id, t])),
  };
}

/**
 * The Etsy defaults a product gets from its category and artist templates:
 * the same merge `pushProductToEtsy` does, so the checklist on screen and the
 * check on the server agree.
 */
export function etsyDefaultsFor(
  product: Pick<Product, 'categoryId' | 'artistId'>,
  templates: EtsyTemplateIndex
): EtsyListingDefaults {
  return mergeEtsyTemplates(
    product.categoryId ? templates.categories.get(product.categoryId) : undefined,
    product.artistId ? templates.artists.get(product.artistId) : undefined
  );
}

/**
 * The materials an Etsy listing gets: the product's own, else the templates'.
 */
export function etsyMaterialsFor(
  product: Pick<Product, 'materials'>,
  defaults: EtsyListingDefaults
): string[] | undefined {
  return product.materials && product.materials.length > 0
    ? product.materials
    : defaults.materials;
}

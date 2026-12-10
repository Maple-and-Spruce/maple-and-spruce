/**
 * Split Product (#382)
 *
 * Takes pieces off a draft into new drafts: a grouped type into individual
 * pieces, or into finer products (by stone, by design), so sales can be read
 * per kind and one-of-a-kind pieces can have their own listing. What the
 * parts take, the original loses; taking everything removes the original.
 *
 * Only a draft that is not in Square yet: splitting a product on sale would
 * have to move stock between Square items, which belongs in Square.
 *
 * The parts keep the original's maker, category, Etsy decision, count
 * status, notes and import key (so re-importing the file does not bring the
 * type back).
 *
 * Admin and clerk, on the products router (Firestore only, no Square).
 */
import { throwInvalidArgument, throwNotFound } from '@maple/firebase/functions';
import { ProductRepository } from '@maple/firebase/database';
import { planSplit, type Product } from '@maple/ts/domain';
import type {
  SplitProductRequest,
  SplitProductResponse,
} from '@maple/ts/firebase/api-types';

export async function splitProduct(data: SplitProductRequest): Promise<SplitProductResponse> {
  if (!data.id) throwInvalidArgument('Product ID is required');
  const original = await ProductRepository.findById(data.id);
  if (!original) throwNotFound('Product', data.id);

  const parts = data.parts ?? [];
  const plan = planSplit(original, parts);
  if (plan.problems.length > 0) throwInvalidArgument(plan.problems.join(' '));

  const base = original.variants[0];
  const created: Product[] = [];
  for (const part of parts) {
    const product = await ProductRepository.create(
      {
        artistId: original.artistId,
        categoryId: original.categoryId,
        customCommissionRate: original.customCommissionRate,
        status: 'draft',
        name: part.name.trim(),
        description: original.squareCache.description,
        priceCents: part.priceCents ?? base.priceCents,
        quantity: part.quantity,
        etsyIntent: original.etsyIntent,
        listingMode: part.quantity === 1 ? 'individual' : (original.listingMode ?? 'grouped'),
        countVerified: original.countVerified,
        materials: part.materials ?? original.materials,
        dimensions: original.dimensions,
        importKey: original.importKey,
        notes: original.notes,
      },
      null,
    );
    created.push(product);
  }

  if (plan.remaining === 0) {
    await ProductRepository.delete(original.id);
    return { created, remaining: null };
  }

  await ProductRepository.updateDraftListing(original.id, {
    variants: [{ ...base, quantity: plan.remaining }],
  });
  const remaining = await ProductRepository.findById(original.id);
  return { created, remaining: remaining ?? null };
}

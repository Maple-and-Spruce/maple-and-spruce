/**
 * Make Products Sellable (#382)
 *
 * The bulk step after an import: every draft that is ready to sell with no
 * one looking at it first (`isReadyToSell`: complete, and counted by hand)
 * goes into Square with its codes and stock, and becomes active. Drafts with
 * an estimated count, a guessed maker or anything missing are left for a
 * person.
 *
 * `dryRun` reads Firestore only and lists what would be sold, so the button
 * can say how many Square items it will create before it creates any.
 *
 * The SKUs in use are read once for the whole batch, without the drafts
 * being sold, and grow as each draft gets its codes, so two drafts can never
 * be given the same code. A draft Square refuses is reported and the rest
 * carry on.
 *
 * Admin and clerk, on the productCatalog router.
 */
import type { FunctionContext } from '@maple/firebase/functions';
import { ArtistRepository, ProductRepository } from '@maple/firebase/database';
import {
  Square,
  type SquareSecrets,
  type SquareStrings,
} from '@maple/firebase/square';
import { isReadyToSell } from '@maple/ts/domain';
import type {
  MakeProductsSellableRequest,
  MakeProductsSellableResponse,
} from '@maple/ts/firebase/api-types';
import { putDraftInSquare } from './make-product-sellable';
import { loadTakenSkus } from './register-codes';

export async function makeProductsSellable(
  data: MakeProductsSellableRequest,
  _context: FunctionContext,
  secrets: SquareSecrets,
  strings: SquareStrings,
): Promise<MakeProductsSellableResponse> {
  const dryRun = data.dryRun === true;
  const [all, artists] = await Promise.all([
    ProductRepository.findAll(),
    ArtistRepository.findAll(),
  ]);
  const artistById = new Map(artists.map((a) => [a.id, a]));
  const ready = all.filter((p) => isReadyToSell(p, artistById.get(p.artistId)));

  const listed = ready.map((p) => ({ productId: p.id, name: p.squareCache.name }));
  if (dryRun || ready.length === 0) {
    return { dryRun, sold: dryRun ? listed : [], failed: [] };
  }

  const square = new Square(secrets, strings);
  // The batch's own SKUs are left out: each is checked as its draft is sold.
  const taken = await loadTakenSkus({
    square,
    excludeProductIds: new Set(ready.map((p) => p.id)),
  });

  const response: MakeProductsSellableResponse = { dryRun, sold: [], failed: [] };
  for (const draft of ready) {
    try {
      await putDraftInSquare(draft, square, taken);
      response.sold.push({ productId: draft.id, name: draft.squareCache.name });
    } catch (error) {
      response.failed.push({
        productId: draft.id,
        name: draft.squareCache.name,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return response;
}

/**
 * Splitting a draft into finer products (#382).
 *
 * The walkthrough counted by type ("labradorite rings, 9"), but Katie wants
 * to see what sells by stone or design, and a one-of-a-kind piece wants its
 * own listing. A split takes pieces off a draft into new drafts, carrying
 * the quantity across: what the parts take, the original loses. Taking all
 * of it removes the original.
 */
import { getTotalQuantity, isInSquare, type Product } from './product';

export interface SplitPart {
  name: string;
  quantity: number;
  /** Defaults to the original's price. */
  priceCents?: number;
  /** Replaces the original's materials when given (e.g. the stone). */
  materials?: string[];
}

export interface SplitPlan {
  /** What stays on the original; 0 means the original goes. */
  remaining: number;
  /** Why the split cannot happen; empty when it can. */
  problems: string[];
}

/** Checks a split before anything is written. */
export function planSplit(
  product: Pick<Product, 'status' | 'squareItemId' | 'variants'>,
  parts: SplitPart[]
): SplitPlan {
  const problems: string[] = [];
  const total = getTotalQuantity(product);

  if (product.status !== 'draft' || isInSquare(product)) {
    problems.push('Only a draft that is not in Square yet can be split.');
  }
  if (product.variants.length !== 1) {
    problems.push('A product with several variants cannot be split; edit its variants instead.');
  }
  if (parts.length === 0) problems.push('Add at least one part.');
  parts.forEach((p, i) => {
    if (!p.name.trim()) problems.push(`Part ${i + 1} needs a name.`);
    if (!Number.isInteger(p.quantity) || p.quantity < 1) {
      problems.push(`Part ${i + 1} needs a quantity of at least 1.`);
    }
    if (p.priceCents !== undefined && (!Number.isInteger(p.priceCents) || p.priceCents < 0)) {
      problems.push(`Part ${i + 1} has an invalid price.`);
    }
  });

  const taken = parts.reduce((n, p) => n + (Number.isFinite(p.quantity) ? p.quantity : 0), 0);
  if (taken > total) {
    problems.push(`The parts add up to ${taken}, but there are only ${total}.`);
  }

  return { remaining: Math.max(total - taken, 0), problems };
}

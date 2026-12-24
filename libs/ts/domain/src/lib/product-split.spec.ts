import { describe, it, expect } from 'vitest';
import { planSplit } from './product-split';
import type { Product } from './product';

const draft = (quantity: number, over: Partial<Product> = {}) =>
  ({
    status: 'draft',
    squareItemId: '',
    variants: [{ id: 'v', label: 'Regular', sku: '', priceCents: 1200, quantity }],
    ...over,
  }) as Pick<Product, 'status' | 'squareItemId' | 'variants'>;

describe('planSplit', () => {
  it('carries the quantity across and keeps the rest on the original', () => {
    expect(
      planSplit(draft(9), [
        { name: 'Ring, labradorite', quantity: 4 },
        { name: 'Ring, amethyst', quantity: 3 },
      ]),
    ).toEqual({ remaining: 2, problems: [] });
  });

  it('reports 0 remaining when the parts take everything', () => {
    expect(planSplit(draft(2), [{ name: 'A', quantity: 1 }, { name: 'B', quantity: 1 }]).remaining).toBe(0);
  });

  it('refuses parts that add up to more than there are', () => {
    expect(planSplit(draft(2), [{ name: 'A', quantity: 3 }]).problems).toEqual([
      'The parts add up to 3, but there are only 2.',
    ]);
  });

  it('refuses a blank name, a zero quantity and a bad price', () => {
    expect(planSplit(draft(5), [{ name: ' ', quantity: 0, priceCents: -1 }]).problems).toEqual([
      'Part 1 needs a name.',
      'Part 1 needs a quantity of at least 1.',
      'Part 1 has an invalid price.',
    ]);
  });

  it('refuses a product in Square, one with several variants, and no parts', () => {
    expect(planSplit(draft(5, { squareItemId: 'SQ', status: 'active' }), [{ name: 'A', quantity: 1 }]).problems[0]).toMatch(/Only a draft/);
    const multi = draft(5, {
      variants: [
        { id: 'a', label: 'S', sku: '', priceCents: 1, quantity: 2 },
        { id: 'b', label: 'L', sku: '', priceCents: 1, quantity: 3 },
      ],
    });
    expect(planSplit(multi, [{ name: 'A', quantity: 1 }]).problems[0]).toMatch(/several variants/);
    expect(planSplit(draft(5), []).problems).toEqual(['Add at least one part.']);
  });
});

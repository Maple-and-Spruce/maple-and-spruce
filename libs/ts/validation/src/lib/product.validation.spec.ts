import { describe, it, expect } from 'vitest';
import { productValidation } from './product.validation';
import type { CreateProductInput } from '@maple/ts/domain';

describe('productValidation', () => {
  // Legacy single-variant input (backward compatible)
  const validProduct: CreateProductInput = {
    artistId: 'artist-123',
    status: 'active',
    name: 'Handmade Pottery Bowl',
    priceCents: 2500,
    quantity: 5,
  };

  // New variant-aware input
  const validProductWithVariants: CreateProductInput = {
    artistId: 'artist-123',
    status: 'active',
    name: 'Handmade Earrings',
    variants: [
      { label: 'Small', priceCents: 1500, quantity: 3 },
      { label: 'Large', priceCents: 2500, quantity: 5 },
    ],
    variantProperties: ['Size'],
  };

  describe('valid data', () => {
    it('passes with all required fields (legacy)', () => {
      const result = productValidation(validProduct);
      expect(result.isValid()).toBe(true);
    });

    it('passes with optional fields', () => {
      const result = productValidation({
        ...validProduct,
        categoryId: 'cat-123',
        customCommissionRate: 0.25,
        description: 'A beautiful handmade bowl',
      });
      expect(result.isValid()).toBe(true);
    });

    it('passes with variants', () => {
      const result = productValidation(validProductWithVariants);
      expect(result.isValid()).toBe(true);
    });

    it('passes with single variant', () => {
      const result = productValidation({
        ...validProductWithVariants,
        variants: [{ label: 'Regular', priceCents: 2500, quantity: 5 }],
      });
      expect(result.isValid()).toBe(true);
    });
  });

  describe('artistId field', () => {
    it('fails when artistId is missing', () => {
      const result = productValidation({
        ...validProduct,
        artistId: '',
      });
      expect(result.isValid()).toBe(false);
      expect(result.getErrors('artistId')).toContain('Artist is required');
    });
  });

  describe('status field', () => {
    it('fails when status is missing', () => {
      const result = productValidation({
        ...validProduct,
        status: '' as 'active',
      });
      expect(result.isValid()).toBe(false);
      expect(result.getErrors('status')).toContain('Status is required');
    });

    it('fails when status is invalid', () => {
      const result = productValidation({
        ...validProduct,
        status: 'invalid' as 'active',
      });
      expect(result.isValid()).toBe(false);
      expect(result.getErrors('status')).toContain(
        'Status must be active, draft, or discontinued'
      );
    });

    it('passes with all valid statuses', () => {
      const validStatuses: ('active' | 'draft' | 'discontinued')[] = [
        'active',
        'draft',
        'discontinued',
      ];
      validStatuses.forEach((status) => {
        const result = productValidation({ ...validProduct, status });
        expect(result.hasErrors('status')).toBe(false);
      });
    });
  });

  describe('customCommissionRate field', () => {
    it('passes when commission rate is undefined (optional)', () => {
      const result = productValidation({
        ...validProduct,
        customCommissionRate: undefined,
      });
      expect(result.hasErrors('customCommissionRate')).toBe(false);
    });

    it('fails when commission rate is negative', () => {
      const result = productValidation({
        ...validProduct,
        customCommissionRate: -0.1,
      });
      expect(result.isValid()).toBe(false);
      expect(result.getErrors('customCommissionRate')).toContain(
        'Commission rate must be between 0 and 1'
      );
    });

    it('fails when commission rate exceeds 1', () => {
      const result = productValidation({
        ...validProduct,
        customCommissionRate: 1.5,
      });
      expect(result.isValid()).toBe(false);
    });

    it('passes with boundary values 0 and 1', () => {
      [0, 1].forEach((rate) => {
        const result = productValidation({
          ...validProduct,
          customCommissionRate: rate,
        });
        expect(result.hasErrors('customCommissionRate')).toBe(false);
      });
    });
  });

  describe('name field', () => {
    it('fails when name is missing', () => {
      const result = productValidation({
        ...validProduct,
        name: '',
      });
      expect(result.isValid()).toBe(false);
      expect(result.getErrors('name')).toContain('Name is required');
    });

    it('fails when name is too short', () => {
      const result = productValidation({
        ...validProduct,
        name: 'A',
      });
      expect(result.isValid()).toBe(false);
      expect(result.getErrors('name')).toContain(
        'Name must be at least 2 characters'
      );
    });

    it('passes with 2-character name', () => {
      const result = productValidation({
        ...validProduct,
        name: 'AB',
      });
      expect(result.hasErrors('name')).toBe(false);
    });
  });

  // --- Legacy single-variant fields ---

  describe('priceCents field (legacy)', () => {
    it('fails when price is missing', () => {
      const result = productValidation({
        ...validProduct,
        priceCents: undefined as unknown as number,
      });
      expect(result.isValid()).toBe(false);
      expect(result.getErrors('priceCents')).toContain('Price is required');
    });

    it('fails when price is 0', () => {
      const result = productValidation({
        ...validProduct,
        priceCents: 0,
      });
      expect(result.isValid()).toBe(false);
      expect(result.getErrors('priceCents')).toContain(
        'Price must be greater than 0'
      );
    });

    it('fails when price is negative', () => {
      const result = productValidation({
        ...validProduct,
        priceCents: -100,
      });
      expect(result.isValid()).toBe(false);
    });

    it('fails when price exceeds $100,000', () => {
      const result = productValidation({
        ...validProduct,
        priceCents: 10000001, // $100,000.01
      });
      expect(result.isValid()).toBe(false);
      expect(result.getErrors('priceCents')).toContain(
        'Price cannot exceed $100,000'
      );
    });

    it('passes with maximum allowed price ($100,000)', () => {
      const result = productValidation({
        ...validProduct,
        priceCents: 10000000, // $100,000.00
      });
      expect(result.hasErrors('priceCents')).toBe(false);
    });

    it('passes with minimum valid price (1 cent)', () => {
      const result = productValidation({
        ...validProduct,
        priceCents: 1,
      });
      expect(result.hasErrors('priceCents')).toBe(false);
    });
  });

  describe('quantity field (legacy)', () => {
    it('fails when quantity is missing', () => {
      const result = productValidation({
        ...validProduct,
        quantity: undefined as unknown as number,
      });
      expect(result.isValid()).toBe(false);
      expect(result.getErrors('quantity')).toContain('Quantity is required');
    });

    it('fails when quantity is negative', () => {
      const result = productValidation({
        ...validProduct,
        quantity: -1,
      });
      expect(result.isValid()).toBe(false);
      expect(result.getErrors('quantity')).toContain(
        'Quantity must be 0 or greater'
      );
    });

    it('fails when quantity is not a whole number', () => {
      const result = productValidation({
        ...validProduct,
        quantity: 2.5,
      });
      expect(result.isValid()).toBe(false);
      expect(result.getErrors('quantity')).toContain(
        'Quantity must be a whole number'
      );
    });

    it('passes with 0 quantity', () => {
      const result = productValidation({
        ...validProduct,
        quantity: 0,
      });
      expect(result.hasErrors('quantity')).toBe(false);
    });

    it('passes with positive whole number', () => {
      const result = productValidation({
        ...validProduct,
        quantity: 100,
      });
      expect(result.hasErrors('quantity')).toBe(false);
    });
  });

  // --- Variant validation ---

  describe('variants validation', () => {
    it('fails when a variant label is blank', () => {
      const result = productValidation({
        ...validProductWithVariants,
        variants: [{ label: '', priceCents: 1000, quantity: 1 }],
      });
      expect(result.hasErrors('variants')).toBe(true);
      expect(result.getErrors('variants')).toContain(
        'Each variant must have a label'
      );
    });

    it('fails when a variant price is 0', () => {
      const result = productValidation({
        ...validProductWithVariants,
        variants: [{ label: 'Small', priceCents: 0, quantity: 1 }],
      });
      expect(result.hasErrors('variants')).toBe(true);
      expect(result.getErrors('variants')).toContain(
        'Each variant price must be greater than 0'
      );
    });

    it('fails when a variant price exceeds $100,000', () => {
      const result = productValidation({
        ...validProductWithVariants,
        variants: [{ label: 'Small', priceCents: 10000001, quantity: 1 }],
      });
      expect(result.hasErrors('variants')).toBe(true);
      expect(result.getErrors('variants')).toContain(
        'Each variant price cannot exceed $100,000'
      );
    });

    it('fails when a variant quantity is negative', () => {
      const result = productValidation({
        ...validProductWithVariants,
        variants: [{ label: 'Small', priceCents: 1000, quantity: -1 }],
      });
      expect(result.hasErrors('variants')).toBe(true);
      expect(result.getErrors('variants')).toContain(
        'Each variant quantity must be 0 or greater'
      );
    });

    it('fails when a variant quantity is not a whole number', () => {
      const result = productValidation({
        ...validProductWithVariants,
        variants: [{ label: 'Small', priceCents: 1000, quantity: 2.5 }],
      });
      expect(result.hasErrors('variants')).toBe(true);
      expect(result.getErrors('variants')).toContain(
        'Each variant quantity must be a whole number'
      );
    });

    it('fails when variant labels are duplicated', () => {
      const result = productValidation({
        ...validProductWithVariants,
        variants: [
          { label: 'Small', priceCents: 1000, quantity: 1 },
          { label: 'Small', priceCents: 1500, quantity: 2 },
        ],
      });
      expect(result.hasErrors('variants')).toBe(true);
      expect(result.getErrors('variants')).toContain(
        'Variant labels must be unique'
      );
    });

    it('passes with valid multi-variant input', () => {
      const result = productValidation(validProductWithVariants);
      expect(result.hasErrors('variants')).toBe(false);
    });

    it('does not validate legacy priceCents/quantity when variants are present', () => {
      // variants present means legacy fields are ignored
      const result = productValidation({
        artistId: 'artist-123',
        status: 'active',
        name: 'Test',
        variants: [{ label: 'Regular', priceCents: 1000, quantity: 1 }],
        // Legacy fields deliberately omitted — should not cause errors
      });
      expect(result.hasErrors('priceCents')).toBe(false);
      expect(result.hasErrors('quantity')).toBe(false);
    });
  });

  describe('single-field validation', () => {
    it('only validates specified field', () => {
      const invalidData = {
        artistId: '', // invalid
        status: '' as 'active', // invalid
        name: '', // invalid
        priceCents: 0, // invalid
        quantity: -1, // invalid
      };

      const result = productValidation(invalidData, 'name');
      expect(result.hasErrors('name')).toBe(true);
      expect(result.hasErrors('artistId')).toBe(false);
      expect(result.hasErrors('priceCents')).toBe(false);
    });

  });

  describe('partial-update validation (array of fields)', () => {
    // When Vest's only() scopes validation to a subset of fields, the fields
    // whose tests didn't run report valid:false at the per-field level, which
    // makes the top-level isValid() unreliable. Callers gate on hasErrors()
    // instead; these tests mirror that contract.

    it('only validates the fields in the provided array', () => {
      // A status-only update patch: name/priceCents/quantity are absent,
      // which would normally fail the "required" tests. Passing only the
      // fields that are present should scope validation to those fields.
      const patch = { status: 'draft' as const };

      const result = productValidation(patch, ['status']);
      expect(result.hasErrors()).toBe(false);
      expect(result.hasErrors('name')).toBe(false);
      expect(result.hasErrors('priceCents')).toBe(false);
      expect(result.hasErrors('quantity')).toBe(false);
    });

    it('catches invalid status in a partial update', () => {
      const patch = { status: 'archived' as 'active' };

      const result = productValidation(patch, ['status']);
      expect(result.hasErrors()).toBe(true);
      expect(result.getErrors('status')).toContain(
        'Status must be active, draft, or discontinued'
      );
    });

    it('catches out-of-range commission rate in a partial update', () => {
      const patch = { customCommissionRate: 1.5 };

      const result = productValidation(patch, ['customCommissionRate']);
      expect(result.hasErrors()).toBe(true);
      expect(result.getErrors('customCommissionRate')).toContain(
        'Commission rate must be between 0 and 1'
      );
    });

    it('allows a valid multi-field partial update (status + commission)', () => {
      const patch = {
        status: 'active' as const,
        customCommissionRate: 0.3,
      };

      const result = productValidation(patch, [
        'status',
        'customCommissionRate',
      ]);
      expect(result.hasErrors()).toBe(false);
    });

    it('does not require name/price/quantity when not in the field list', () => {
      // Simulates an artistId-only patch. Without array scoping this would
      // fail "Name is required" / "Price is required" / "Quantity is required".
      const patch = { artistId: 'artist-999' };

      const result = productValidation(patch, ['artistId']);
      expect(result.hasErrors()).toBe(false);
    });
  });

  describe('drafts (#380)', () => {
    it('lets a draft have no artist and no price yet', () => {
      const result = productValidation({
        status: 'draft',
        name: 'Striped shawl',
        quantity: 1,
      });
      expect(result.hasErrors()).toBe(false);
    });

    it('lets a draft variant be priced at zero', () => {
      const result = productValidation({
        status: 'draft',
        name: 'Crochet blanket',
        variants: [{ label: 'Regular', priceCents: 0, quantity: 2 }],
      });
      expect(result.hasErrors()).toBe(false);
    });

    it('still refuses a negative price on a draft', () => {
      const result = productValidation({
        status: 'draft',
        name: 'Crochet blanket',
        priceCents: -100,
        quantity: 1,
      });
      expect(result.getErrors('priceCents')).toContain(
        'Price must be greater than 0'
      );
    });

    it('still requires an artist and a price once active', () => {
      const result = productValidation({ status: 'active', name: 'Mug', quantity: 1 });
      expect(result.getErrors('artistId')).toContain('Artist is required');
      expect(result.getErrors('priceCents')).toContain('Price is required');
    });
  });

  describe('listing workflow fields', () => {
    it('accepts the known values', () => {
      const result = productValidation({
        ...validProduct,
        kind: 'service',
        etsyIntent: 'undecided',
        listingMode: 'individual',
        dimensions: '18 in cord',
        materials: ['labradorite'],
      });
      expect(result.isValid()).toBe(true);
    });

    it('refuses an unknown Etsy decision or listing mode', () => {
      const result = productValidation({
        ...validProduct,
        etsyIntent: 'maybe' as never,
        listingMode: 'bulk' as never,
        kind: 'lesson' as never,
      });
      expect(result.hasErrors('kind')).toBe(true);
      expect(result.hasErrors('etsyIntent')).toBe(true);
      expect(result.hasErrors('listingMode')).toBe(true);
    });

    it('treats optional fields sent as null (a blank form field over a callable) as unset', () => {
      const result = productValidation(
        {
          ...validProduct,
          dimensions: null,
          kind: null,
          etsyIntent: null,
          listingMode: null,
        } as never,
        ['dimensions', 'kind', 'etsyIntent', 'listingMode'],
      );
      expect(result.hasErrors()).toBe(false);
    });

    it('refuses a blank material and an over-long size', () => {
      const result = productValidation({
        ...validProduct,
        materials: ['copper', ' '],
        dimensions: 'x'.repeat(101),
      });
      expect(result.hasErrors('materials')).toBe(true);
      expect(result.hasErrors('dimensions')).toBe(true);
    });
  });
});

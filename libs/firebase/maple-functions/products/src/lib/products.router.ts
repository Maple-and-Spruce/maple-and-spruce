/**
 * products — shop inventory, its categories and its sales in `maple-core`, as one Cloud
 * Function (ADR-029, #68).
 *
 * Every route is gated `[Admin, Clerk]`: the clerk runs the shop floor. Only
 * the Etsy template routes that came from their own functions (#70) stay
 * admin-only, as they were. The
 * product writes that call Square (`createProduct`, `updateProduct`,
 * `uploadProductImage`) are on the `productCatalog` router in `maple-square` —
 * a router is per (domain × codebase). `uploadCategoryGalleryImage` serves
 * *class* categories, so it belongs with classes (#74), not here.
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts` reads
 * `requiringRole` off the AST and cannot see through a helper.
 */
import { Functions, Role, throwNotFound } from '@maple/firebase/functions';
import {
  CategoryRepository,
  EtsyTemplateRepository,
  ProductRepository,
} from '@maple/firebase/database';
import { mergeEtsyTemplates } from '@maple/ts/domain';
import { categoryValidation } from '@maple/ts/validation';
import { productsApi } from '@maple/ts/firebase/api-contract';
import { getSales } from './get-sales';
import { importProducts } from './import-products';
import { recordSale } from './record-sale';
import { splitProduct } from './split-product';

export const products = Functions.router(productsApi, {
  /** All products, optionally filtered by artistId or status. */
  getProducts: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(async (data) => {
      const products = await ProductRepository.findAll({
        artistId: data.artistId,
        status: data.status,
      });

      return { products };
    }),

  getProduct: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(async (data) => {
      const product = await ProductRepository.findById(data.id);

      if (!product) {
        throwNotFound('Product', data.id);
      }

      return { product };
    }),

  deleteProduct: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(async (data) => {
      const existing = await ProductRepository.findById(data.id);
      if (!existing) {
        throwNotFound('Product', data.id);
      }

      await ProductRepository.delete(data.id);

      return { success: true };
    }),

  /** Drafts from the walkthrough CSV, skipping rows already imported (#382). */
  importProducts: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(importProducts),

  /** A draft split into finer drafts, carrying the quantity across (#382). */
  splitProduct: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(splitProduct),

  /**
   * Every category and artist Etsy template (#383), so the pipeline can show
   * each product's Etsy checklist without a call per row. Read only.
   */
  listEtsyTemplates: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(async () => {
      const [categoryTemplates, artistTemplates] = await Promise.all([
        EtsyTemplateRepository.getAllCategoryTemplates(),
        EtsyTemplateRepository.getAllArtistTemplates(),
      ]);
      return { categoryTemplates, artistTemplates };
    }),

  /** The Etsy defaults for one category and artist, merged. */
  getEtsyTemplates: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(async (data) => {
      const { categoryId, artistId } = data;

      const [categoryTemplate, artistTemplate] = await Promise.all([
        categoryId
          ? EtsyTemplateRepository.getCategoryTemplate(categoryId)
          : Promise.resolve(undefined),
        artistId
          ? EtsyTemplateRepository.getArtistTemplate(artistId)
          : Promise.resolve(undefined),
      ]);

      const merged = mergeEtsyTemplates(categoryTemplate, artistTemplate);

      return {
        merged,
        categoryTemplate,
        artistTemplate,
      };
    }),

  /** A category's Etsy defaults. */
  saveEtsyCategoryTemplate: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(async (data) => {
      const { categoryId, categoryName, defaults } = data;

      if (!categoryId) {
        throw new Error('categoryId is required');
      }
      if (!categoryName) {
        throw new Error('categoryName is required');
      }

      const template = await EtsyTemplateRepository.saveCategoryTemplate(
        categoryId,
        categoryName,
        defaults
      );

      return { template };
    }),

  /** An artist's Etsy defaults, which win over the category's. */
  saveEtsyArtistTemplate: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(async (data) => {
      const { artistId, artistName, defaults } = data;

      if (!artistId) {
        throw new Error('artistId is required');
      }
      if (!artistName) {
        throw new Error('artistName is required');
      }

      const template = await EtsyTemplateRepository.saveArtistTemplate(
        artistId,
        artistName,
        defaults
      );

      return { template };
    }),

  /** Sales from the register, Etsy and by hand, by artist, source or date. */
  getSales: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(getSales),

  /** A sale entered by hand: takes it off the stock and splits the commission. */
  recordSale: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(recordSale),

  /** All categories, in display order. */
  getCategories: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(async () => {
      const categories = await CategoryRepository.findAll();

      return { categories };
    }),

  createCategory: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(async (data) => {
      const validationResult = categoryValidation(data);
      if (!validationResult.isValid()) {
        const errors = validationResult.getErrors();
        const errorMessages = Object.entries(errors)
          .map(([field, msgs]) => `${field}: ${msgs.join(', ')}`)
          .join('; ');
        throw new Error(`Validation failed: ${errorMessages}`);
      }

      const existingCategory = await CategoryRepository.findByName(data.name);
      if (existingCategory) {
        throw new Error(`A category with name "${data.name}" already exists`);
      }

      const category = await CategoryRepository.create(data);

      return { category };
    }),

  updateCategory: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(async (data) => {
      const existing = await CategoryRepository.findById(data.id);
      if (!existing) {
        throwNotFound('Category', data.id);
      }

      // Validate the merged result, so a partial update is checked whole.
      const merged = { ...existing, ...data };
      const validationResult = categoryValidation(merged);
      if (!validationResult.isValid()) {
        const errors = validationResult.getErrors();
        const errorMessages = Object.entries(errors)
          .map(([field, msgs]) => `${field}: ${msgs.join(', ')}`)
          .join('; ');
        throw new Error(`Validation failed: ${errorMessages}`);
      }

      if (data.name && data.name !== existing.name) {
        const existingWithName = await CategoryRepository.findByName(data.name);
        if (existingWithName) {
          throw new Error(`A category with name "${data.name}" already exists`);
        }
      }

      const category = await CategoryRepository.update(data);

      return { category };
    }),

  /**
   * Sets every category's order from its position in `categoryIds`, in one
   * batch. The list must name each existing category exactly once.
   */
  reorderCategories: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(
      async (data) => {
        const { categoryIds } = data;

        if (!Array.isArray(categoryIds) || categoryIds.length === 0) {
          throw new Error('categoryIds must be a non-empty array');
        }

        const existingCategories = await CategoryRepository.findAll();
        const existingIds = new Set(existingCategories.map((c) => c.id));

        const invalidIds = categoryIds.filter((id) => !existingIds.has(id));
        if (invalidIds.length > 0) {
          throw new Error(`Invalid category IDs: ${invalidIds.join(', ')}`);
        }

        const uniqueIds = new Set(categoryIds);
        if (uniqueIds.size !== categoryIds.length) {
          throw new Error('Duplicate category IDs in request');
        }

        const categories = await CategoryRepository.reorderAll(categoryIds);

        return { categories };
      }
    ),

  /** Refused while any product still uses the category. */
  deleteCategory: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(async (data) => {
      const existing = await CategoryRepository.findById(data.id);
      if (!existing) {
        throwNotFound('Category', data.id);
      }

      const productCount = await CategoryRepository.countProductsWithCategory(
        data.id
      );
      if (productCount > 0) {
        throw new Error(
          `Cannot delete category "${existing.name}" because ${productCount} product(s) are using it. ` +
            'Please reassign or remove the category from those products first.'
        );
      }

      await CategoryRepository.delete(data.id);

      return { success: true };
    }),
});

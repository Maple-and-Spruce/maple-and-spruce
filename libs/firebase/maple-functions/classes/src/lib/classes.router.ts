/**
 * classes: classes and workshops, their categories and their photos, for staff,
 * as one Cloud Function in `maple-core` (ADR-029, #74). The website reads a
 * class through `publicSite`.
 *
 * Clerks can read both, and add photos to a category. Everything else is
 * admin-only. These write our records: triggers on `classes/{id}` carry a change
 * to the calendar, Webflow and Square.
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts` reads
 * `requiringRole` off the AST and cannot see through a helper.
 */
import { Functions, Role } from '@maple/firebase/functions';
import { classMonthPlanValidation, classValidation } from '@maple/ts/validation';
import { classesApi } from '@maple/ts/firebase/api-contract';
import { getClassMonthPlans, setClassMonthPlan } from './class-month-plans';
import { createClass } from './create-class';
import { createClassCategory } from './create-class-category';
import { deleteClass } from './delete-class';
import { deleteClassCategory } from './delete-class-category';
import { duplicateClass } from './duplicate-class';
import { getClass } from './get-class';
import { getClassCategories } from './get-class-categories';
import { getClasses } from './get-classes';
import { reorderClassCategories } from './reorder-class-categories';
import { updateClass } from './update-class';
import { updateClassCategory } from './update-class-category';
import { uploadCategoryGalleryImage } from './upload-category-gallery-image';
import { uploadClassGalleryImage } from './upload-class-gallery-image';
import { uploadClassImage } from './upload-class-image';

export const classes = Functions.router(classesApi, {
  /** Classes, optionally by status, category, instructor or still to come. */
  getClasses: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(getClasses),

  getClass: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(getClass),

  createClass: Functions.endpoint
    .requiringRole(Role.Admin)
    .validating(classValidation)
    .asRoute(createClass),

  /** Refused if it takes away a private hour someone has booked. */
  updateClass: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(updateClass),

  /** Refused while any registration points at it, whatever its status. */
  deleteClass: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(deleteClass),

  /** A draft copy with no dates. */
  duplicateClass: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(duplicateClass),

  /** When Home may ask about each month's classes again. */
  getClassMonthPlans: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(getClassMonthPlans),

  setClassMonthPlan: Functions.endpoint
    .requiringRole(Role.Admin)
    .validating(classMonthPlanValidation)
    .asRoute(setClassMonthPlan),

  /** All categories, in display order. */
  getClassCategories: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(getClassCategories),

  createClassCategory: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(createClassCategory),

  updateClassCategory: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(updateClassCategory),

  /** Refused while a class uses it. */
  deleteClassCategory: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(deleteClassCategory),

  reorderClassCategories: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(reorderClassCategories),

  /** The class's main photo. Can be sent before the class is saved. */
  uploadClassImage: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(uploadClassImage),

  /** One of the class's other photos. */
  uploadClassGalleryImage: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(uploadClassGalleryImage),

  /** A photo for a category's pool. */
  uploadCategoryGalleryImage: Functions.endpoint
    .requiringRole([Role.Admin, Role.Clerk])
    .asRoute(uploadCategoryGalleryImage),
});

/**
 * Create Class Category
 *
 * Creates a new class category (admin only).
 */
import { ClassCategoryRepository } from '@maple/firebase/database';
import { classCategoryValidation } from '@maple/ts/validation';
import type {
  CreateClassCategoryRequest,
  CreateClassCategoryResponse,
} from '@maple/ts/firebase/api-types';

export async function createClassCategory(
  data: CreateClassCategoryRequest
): Promise<CreateClassCategoryResponse> {
  const validationResult = classCategoryValidation(data);
  if (!validationResult.isValid()) {
    const errors = validationResult.getErrors();
    const errorMessages = Object.entries(errors)
      .map(([field, msgs]) => `${field}: ${msgs.join(', ')}`)
      .join('; ');
    throw new Error(`Validation failed: ${errorMessages}`);
  }

  const existing = await ClassCategoryRepository.findByName(data.name);
  if (existing) {
    throw new Error(`A class category with name "${data.name}" already exists`);
  }

  const category = await ClassCategoryRepository.create(data);

  return { category };
}

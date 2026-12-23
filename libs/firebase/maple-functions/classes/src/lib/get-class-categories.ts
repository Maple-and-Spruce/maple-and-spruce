/**
 * Get Class Categories
 *
 * Retrieves all class categories ordered by display order.
 */
import { ClassCategoryRepository } from '@maple/firebase/database';
import type {
  GetClassCategoriesResponse,
} from '@maple/ts/firebase/api-types';

export async function getClassCategories(): Promise<GetClassCategoriesResponse> {
  const categories = await ClassCategoryRepository.findAll();

  return { categories };
}

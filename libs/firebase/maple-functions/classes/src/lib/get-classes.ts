/**
 * Get Classes
 *
 * Retrieves all classes with optional filters.
 */
import { ClassRepository } from '@maple/firebase/database';
import type {
  GetClassesRequest,
  GetClassesResponse,
} from '@maple/ts/firebase/api-types';

export async function getClasses(
  data: GetClassesRequest
): Promise<GetClassesResponse> {
  const classes = await ClassRepository.findAll({
    status: data.status,
    categoryId: data.categoryId,
    instructorId: data.instructorId,
    upcoming: data.upcoming,
  });

  return { classes };
}

/**
 * Get Class
 *
 * Retrieves a single class by ID.
 */
import { ClassRepository } from '@maple/firebase/database';
import type {
  GetClassRequest,
  GetClassResponse,
} from '@maple/ts/firebase/api-types';

export async function getClass(
  data: GetClassRequest
): Promise<GetClassResponse> {
  const classItem = await ClassRepository.findById(data.id);

  if (!classItem) {
    throw new Error(`Class not found: ${data.id}`);
  }

  return { class: classItem };
}

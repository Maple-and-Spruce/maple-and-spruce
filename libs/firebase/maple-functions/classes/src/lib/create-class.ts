import { ClassRepository } from '@maple/firebase/database';
import type {
  CreateClassRequest,
  CreateClassResponse,
} from '@maple/ts/firebase/api-types';

export async function createClass(
  data: CreateClassRequest
): Promise<CreateClassResponse> {
  const classItem = await ClassRepository.create(data);
  return { class: classItem };
}

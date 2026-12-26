import { assertRoomCanBeBooked } from '@maple/firebase/functions';
import { ClassRepository } from '@maple/firebase/database';
import type {
  CreateClassRequest,
  CreateClassResponse,
} from '@maple/ts/firebase/api-types';

export async function createClass(
  data: CreateClassRequest
): Promise<CreateClassResponse> {
  await assertRoomCanBeBooked(data.room);
  const classItem = await ClassRepository.create(data);
  return { class: classItem };
}

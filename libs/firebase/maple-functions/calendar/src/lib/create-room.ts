import {
  throwAlreadyExists,
  throwValidationError,
} from '@maple/firebase/functions';
import { RoomRepository } from '@maple/firebase/database';
import { sameRoomName } from '@maple/ts/domain';
import { roomValidation } from '@maple/ts/validation';
import type { CreateRoomRequest, CreateRoomResponse } from '@maple/ts/firebase/api-types';

export async function createRoom(data: CreateRoomRequest): Promise<CreateRoomResponse> {
  const result = roomValidation(data);
  if (result.hasErrors()) throwValidationError(result.getErrors());

  const name = data.name.trim();
  const rooms = await RoomRepository.findAll();
  if (rooms.some((r) => sameRoomName(r.name, name))) {
    throwAlreadyExists('Room', 'name', name);
  }
  return { room: await RoomRepository.create({ name }) };
}

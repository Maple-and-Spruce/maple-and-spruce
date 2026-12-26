import { RoomRepository } from '@maple/firebase/database';
import type { GetRoomsRequest, GetRoomsResponse } from '@maple/ts/firebase/api-types';

/** Every room, retired ones included, so old bookings can still be named. */
export async function getRooms(_data: GetRoomsRequest): Promise<GetRoomsResponse> {
  return { rooms: await RoomRepository.findAll() };
}

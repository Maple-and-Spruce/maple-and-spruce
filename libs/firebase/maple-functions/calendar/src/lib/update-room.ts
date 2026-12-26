/**
 * Rename, retire or bring back a room.
 *
 * Rooms are never deleted: bookings keep the id, and a deleted room would leave
 * them without a name.
 */
import {
  throwAlreadyExists,
  throwFailedPrecondition,
  throwInvalidArgument,
  throwNotFound,
  throwValidationError,
} from '@maple/firebase/functions';
import { CalendarEventRepository, RoomRepository } from '@maple/firebase/database';
import { DEFAULT_LESSON_ROOM, sameRoomName } from '@maple/ts/domain';
import { roomValidation } from '@maple/ts/validation';
import type { UpdateRoomRequest, UpdateRoomResponse } from '@maple/ts/firebase/api-types';

/** How far ahead bookings stop a room being retired. */
const LOOK_AHEAD_MS = 2 * 365 * 24 * 60 * 60 * 1000;

export async function updateRoom(data: UpdateRoomRequest): Promise<UpdateRoomResponse> {
  if (!data.id) throwInvalidArgument('Which room?');
  const rooms = await RoomRepository.findAll();
  const existing = rooms.find((r) => r.id === data.id);
  if (!existing) throwNotFound('Room', data.id);

  const name = data.name?.trim();
  if (name !== undefined) {
    const result = roomValidation({ name });
    if (result.hasErrors()) throwValidationError(result.getErrors());
    if (rooms.some((r) => r.id !== data.id && sameRoomName(r.name, name))) {
      throwAlreadyExists('Room', 'name', name);
    }
  }

  if (data.active === false && existing.active) {
    if (existing.id === DEFAULT_LESSON_ROOM) {
      throwFailedPrecondition(
        `${existing.name} is where lessons go unless they say otherwise, so it can't be retired.`,
      );
    }
    const now = new Date();
    const upcoming = await CalendarEventRepository.findByRoomInRange(
      existing.id,
      now,
      new Date(now.getTime() + LOOK_AHEAD_MS),
    );
    if (upcoming.length > 0) {
      throwFailedPrecondition(
        `${existing.name} still has ${upcoming.length} upcoming ${
          upcoming.length === 1 ? 'booking' : 'bookings'
        }. Move or cancel ${upcoming.length === 1 ? 'it' : 'them'} first.`,
      );
    }
  }

  const room = await RoomRepository.update({ id: data.id, name, active: data.active });
  if (!room) throwNotFound('Room', data.id);
  return { room };
}

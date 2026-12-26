'use client';

import { roomName, type RoomId } from '@maple/ts/domain';
import { useRooms } from '@maple/react/data/room-schedule';

/** A room's name, for showing beside what is booked in it. */
export function useRoomName(room: RoomId): string {
  const { roomsState } = useRooms();
  return roomName(
    room,
    roomsState.status === 'success' ? roomsState.data : undefined
  );
}

/** The same, as an element, for lists where each row has its own room. */
export function RoomName({ room }: { room: RoomId }) {
  return useRoomName(room);
}

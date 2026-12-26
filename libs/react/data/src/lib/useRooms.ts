'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  sortRooms,
  type CreateRoomInput,
  type Room,
  type UpdateRoomInput,
} from '@maple/ts/domain';
import { calendarApi, createClient } from '@maple/ts/firebase/api-contract';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const api = createClient(calendarApi, callRoute);

export const ROOMS_KEY = ['rooms'];

/** Every room, retired ones included, and the calls that change them. */
export function useRooms() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ROOMS_KEY,
    queryFn: async () => (await api.getRooms({})).rooms,
    select: sortRooms,
  });

  const writes = useMemo(() => {
    const list = cachedList<Room>(queryClient, ROOMS_KEY);
    return {
      createRoom: async (input: CreateRoomInput): Promise<Room> => {
        const { room } = await api.createRoom(input);
        list.add(room);
        return room;
      },
      updateRoom: async (input: UpdateRoomInput): Promise<Room> => {
        const { room } = await api.updateRoom(input);
        list.replace(room);
        return room;
      },
    };
  }, [queryClient]);

  return {
    roomsState: useRequestState(query, 'Failed to fetch rooms'),
    ...writes,
  };
}

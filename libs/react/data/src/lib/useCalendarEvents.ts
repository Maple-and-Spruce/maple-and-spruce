'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CalendarEvent,
  CalendarEventType,
  CreateCalendarEventInput,
  UpdateCalendarEventInput,
} from '@maple/ts/domain';
import type {
  GetCalendarEventsRequest,
  GetCalendarEventsResponse,
  CreateCalendarEventRequest,
  CreateCalendarEventResponse,
  UpdateCalendarEventRequest,
  UpdateCalendarEventResponse,
  DeleteCalendarEventRequest,
  DeleteCalendarEventResponse,
} from '@maple/ts/firebase/api-types';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { ROOM_SCHEDULE_KEY } from './useRoomSchedule';
import { useRequestState } from './use-request-state';

/**
 * Filters for fetching calendar events
 */
export interface UseCalendarEventsFilters {
  type?: CalendarEventType;
  publicOnly?: boolean;
}

export const CALENDAR_EVENTS_KEY = ['calendarEvents'];

const startOf = (e: CalendarEvent): number => new Date(e.startDateTime).getTime();

const sortByStart = (events: CalendarEvent[]): CalendarEvent[] =>
  [...events].sort((a, b) => startOf(a) - startOf(b));

/** Calendar events matching the filters, and the calls that change them. */
export function useCalendarEvents(filters?: UseCalendarEventsFilters) {
  const type = filters?.type;
  const publicOnly = filters?.publicOnly;

  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...CALENDAR_EVENTS_KEY, { type, publicOnly }],
    queryFn: async () =>
      (
        await callRoute<GetCalendarEventsRequest, GetCalendarEventsResponse>(
          'calendar', 'getCalendarEvents', { type, publicOnly }
        )
      ).calendarEvents,
    select: sortByStart,
    // Saving a class, lesson or Music Together section adds events on the
    // server a moment later, so nothing here can know when to refresh.
    staleTime: 0,
  });

  const writes = useMemo(() => {
    const list = cachedList<CalendarEvent>(
      queryClient,
      [...CALENDAR_EVENTS_KEY, { type, publicOnly }],
      CALENDAR_EVENTS_KEY
    );
    /** An event can hold a room, so what is booked may have changed too. */
    const refreshRooms = () =>
      queryClient.invalidateQueries({ queryKey: ROOM_SCHEDULE_KEY });
    return {
      createCalendarEvent: async (input: CreateCalendarEventInput): Promise<CalendarEvent> => {
        const { calendarEvent } = await callRoute<
          CreateCalendarEventRequest,
          CreateCalendarEventResponse
        >('calendar', 'createCalendarEvent', input);
        list.add(calendarEvent);
        void refreshRooms();
        return calendarEvent;
      },
      updateCalendarEvent: async (input: UpdateCalendarEventInput): Promise<CalendarEvent> => {
        const { calendarEvent } = await callRoute<
          UpdateCalendarEventRequest,
          UpdateCalendarEventResponse
        >('calendar', 'updateCalendarEvent', input);
        list.replace(calendarEvent);
        void refreshRooms();
        return calendarEvent;
      },
      deleteCalendarEvent: async (id: string): Promise<void> => {
        await callRoute<DeleteCalendarEventRequest, DeleteCalendarEventResponse>(
          'calendar', 'deleteCalendarEvent', { id }
        );
        list.remove(id);
        void refreshRooms();
      },
    };
  }, [queryClient, type, publicOnly]);

  return {
    calendarEventsState: useRequestState(query, 'Failed to fetch calendar events'),
    ...writes,
  };
}

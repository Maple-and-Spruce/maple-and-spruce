/**
 * Calendar Event API request/response types
 *
 * Types for Firebase Cloud Function calls related to calendar events.
 * These are shared between client and server for type-safe API calls.
 */
import type {
  CalendarEvent,
  CalendarEventType,
  CreateCalendarEventInput,
  CreateRoomInput,
  Room,
  RoomId,
  RoomBusyWindow,
  UpdateCalendarEventInput,
  UpdateRoomInput,
} from '@maple/ts/domain';

// ============================================================================
// Get Calendar Events (Admin)
// ============================================================================

export interface GetCalendarEventsRequest {
  /** Optional type filter */
  type?: CalendarEventType;
  /** Only return public events */
  publicOnly?: boolean;
}

export interface GetCalendarEventsResponse {
  calendarEvents: CalendarEvent[];
}

// ============================================================================
// Get Calendar Event by ID
// ============================================================================

export interface GetCalendarEventRequest {
  id: string;
}

export interface GetCalendarEventResponse {
  calendarEvent: CalendarEvent;
}

// ============================================================================
// Create Calendar Event
// ============================================================================

export interface CreateCalendarEventRequest extends CreateCalendarEventInput {}

export interface CreateCalendarEventResponse {
  calendarEvent: CalendarEvent;
}

// ============================================================================
// Update Calendar Event
// ============================================================================

export interface UpdateCalendarEventRequest extends UpdateCalendarEventInput {}

export interface UpdateCalendarEventResponse {
  calendarEvent: CalendarEvent;
}

// ============================================================================
// Get Room Schedule
// ============================================================================

export interface GetRoomScheduleRequest {
  room: RoomId;
  /** Start of the range (inclusive) */
  start: Date;
  /** End of the range (exclusive) */
  end: Date;
}

export interface GetRoomScheduleResponse {
  windows: RoomBusyWindow[];
}

// ============================================================================
// Rooms
// ============================================================================

export type GetRoomsRequest = Record<string, never>;

export interface GetRoomsResponse {
  /** Every room, retired ones included */
  rooms: Room[];
}

export interface CreateRoomRequest extends CreateRoomInput {}

export interface CreateRoomResponse {
  room: Room;
}

export interface UpdateRoomRequest extends UpdateRoomInput {}

export interface UpdateRoomResponse {
  room: Room;
}

// ============================================================================
// Delete Calendar Event
// ============================================================================

export interface DeleteCalendarEventRequest {
  id: string;
}

export interface DeleteCalendarEventResponse {
  success: boolean;
}

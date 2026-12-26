import type {
  AddCalendarEmbedSourceRequest,
  AddCalendarEmbedSourceResponse,
  CreateCalendarEventRequest,
  CreateCalendarEventResponse,
  CreateRoomRequest,
  CreateRoomResponse,
  DeleteCalendarEventRequest,
  DeleteCalendarEventResponse,
  GetCalendarEmbedConfigRequest,
  GetCalendarEmbedConfigResponse,
  GetCalendarEventRequest,
  GetCalendarEventResponse,
  GetCalendarEventsRequest,
  GetCalendarEventsResponse,
  GetRoomScheduleRequest,
  GetRoomScheduleResponse,
  GetRoomsRequest,
  GetRoomsResponse,
  RemoveCalendarEmbedSourceRequest,
  RemoveCalendarEmbedSourceResponse,
  UpdateCalendarEmbedConfigRequest,
  UpdateCalendarEmbedConfigResponse,
  UpdateCalendarEventRequest,
  UpdateCalendarEventResponse,
  UpdateRoomRequest,
  UpdateRoomResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** The staff calendar: events, the room schedule and the embed settings. */
export const calendarApi = defineApi('calendar', {
  getCalendarEvents: route<GetCalendarEventsRequest, GetCalendarEventsResponse>(),
  getCalendarEvent: route<GetCalendarEventRequest, GetCalendarEventResponse>(),
  createCalendarEvent: route<CreateCalendarEventRequest, CreateCalendarEventResponse>(),
  updateCalendarEvent: route<UpdateCalendarEventRequest, UpdateCalendarEventResponse>(),
  deleteCalendarEvent: route<DeleteCalendarEventRequest, DeleteCalendarEventResponse>(),
  getRoomSchedule: route<GetRoomScheduleRequest, GetRoomScheduleResponse>(),
  getRooms: route<GetRoomsRequest, GetRoomsResponse>(),
  createRoom: route<CreateRoomRequest, CreateRoomResponse>(),
  updateRoom: route<UpdateRoomRequest, UpdateRoomResponse>(),
  getCalendarEmbedConfig: route<
    GetCalendarEmbedConfigRequest,
    GetCalendarEmbedConfigResponse
  >(),
  updateCalendarEmbedConfig: route<
    UpdateCalendarEmbedConfigRequest,
    UpdateCalendarEmbedConfigResponse
  >(),
  addCalendarEmbedSource: route<
    AddCalendarEmbedSourceRequest,
    AddCalendarEmbedSourceResponse
  >(),
  removeCalendarEmbedSource: route<
    RemoveCalendarEmbedSourceRequest,
    RemoveCalendarEmbedSourceResponse
  >(),
});

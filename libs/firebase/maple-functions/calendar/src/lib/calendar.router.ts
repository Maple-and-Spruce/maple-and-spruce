/**
 * calendar — the staff side of the calendar, as one Cloud Function in
 * `maple-core` (ADR-029, #73): calendar events, rooms and their
 * schedule, and the embed configuration.
 *
 * Every route keeps the gate it had as its own function. Reads and creating an
 * event are open to every staff role, and a lesson teacher may only book a room;
 * editing and deleting events exclude lesson teachers; the embed configuration
 * and changing rooms are admin-only.
 *
 * Deliberately not here: the public calendar URLs. `calendarEmbed` and the nine
 * `.ics` feeds are raw HTTP handlers behind `/calendar/*` Hosting rewrites that
 * families, Google Calendar and Webflow are subscribed to. A route speaks the
 * callable envelope, and those URLs must never change.
 *
 * Each route spells its gate out in full: `tools/check-callable-roles.ts` reads
 * `requiringRole` off the AST and cannot see through a helper.
 */
import { Functions, Role } from '@maple/firebase/functions';
import { calendarApi } from '@maple/ts/firebase/api-contract';
import { getCalendarEvents } from './get-calendar-events';
import { getCalendarEvent } from './get-calendar-event';
import { createCalendarEvent } from './create-calendar-event';
import { updateCalendarEvent } from './update-calendar-event';
import { deleteCalendarEvent } from './delete-calendar-event';
import { getRoomSchedule } from './get-room-schedule';
import { getRooms } from './get-rooms';
import { createRoom } from './create-room';
import { updateRoom } from './update-room';
import { getCalendarEmbedConfig } from './get-calendar-embed-config';
import { updateCalendarEmbedConfig } from './update-calendar-embed-config';
import { addCalendarEmbedSource } from './add-calendar-embed-source';
import { removeCalendarEmbedSource } from './remove-calendar-embed-source';

export const calendar = Functions.router(calendarApi, {
  // Calendar events
  getCalendarEvents: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher, Role.Clerk, Role.LessonTeacher])
    .asRoute(
      getCalendarEvents,
    ),

  getCalendarEvent: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher, Role.Clerk, Role.LessonTeacher])
    .asRoute(
      getCalendarEvent,
    ),

  createCalendarEvent: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher, Role.Clerk, Role.LessonTeacher])
    .asRoute(
      createCalendarEvent,
    ),

  updateCalendarEvent: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher, Role.Clerk])
    .asRoute(
      updateCalendarEvent,
    ),

  deleteCalendarEvent: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher, Role.Clerk])
    .asRoute(
      deleteCalendarEvent,
    ),

  // Room schedule (the dashboard room card and every booking form)
  getRoomSchedule: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher, Role.Clerk, Role.LessonTeacher])
    .asRoute(getRoomSchedule),

  // The rooms themselves: every booking form reads them, admins change them
  getRooms: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher, Role.Clerk, Role.LessonTeacher])
    .asRoute(getRooms),

  createRoom: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(createRoom),

  /** Refused for a room with upcoming bookings, or the lesson default, when retiring. */
  updateRoom: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(updateRoom),

  // Calendar embed configuration (the sources behind /calendar/embed)
  getCalendarEmbedConfig: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(
      getCalendarEmbedConfig,
    ),

  updateCalendarEmbedConfig: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(updateCalendarEmbedConfig),

  addCalendarEmbedSource: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(
      addCalendarEmbedSource,
    ),

  removeCalendarEmbedSource: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(removeCalendarEmbedSource),
});

/**
 * `@maple/react/data/room-schedule`: what a booking form checks a time
 * against. For the rooms, events and lessons libraries, whose components are in
 * many forms and stories. Importing the main entry there
 * would load every data hook with them.
 */
export { useRooms } from './lib/useRooms';
export { useTeacherLessons } from './lib/useTeacherLessons';
export {
  localDayKey,
  useRoomSchedule,
  useRoomWindows,
  type RoomWindowsQuery,
} from './lib/useRoomSchedule';

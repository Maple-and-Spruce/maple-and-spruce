/**
 * `@maple/react/data/room-schedule`: for the rooms and events libraries, whose
 * components are in many forms and stories. Importing the main entry there
 * would load every data hook with them.
 */
export { useRooms } from './lib/useRooms';
export {
  localDayKey,
  useRoomSchedule,
  useRoomWindows,
  type RoomWindowsQuery,
} from './lib/useRoomSchedule';

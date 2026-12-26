import { localDayKey } from './useRoomSchedule';

/** Today in the viewer's own timezone (the browser's), as a request and a query key. */
export function today(): { key: string; from: string; to: string } {
  const now = new Date();
  const [year, month, day] = [now.getFullYear(), now.getMonth(), now.getDate()];
  return {
    key: localDayKey(now),
    from: new Date(year, month, day).toISOString(),
    to: new Date(year, month, day, 23, 59, 59, 999).toISOString(),
  };
}

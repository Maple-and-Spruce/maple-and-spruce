'use client';

import { Alert, Box, Skeleton, Typography } from '@mui/material';
import {
  getDayStrip,
  getRoomConflicts,
  type RoomId,
  type RoomBusyWindow,
  type RoomDaySegment,
} from '@maple/ts/domain';
import { useRoomName } from './useRoomName';
import { useRoomScheduleForDate } from './useRoomScheduleForDate';

/** Format a time as "4:30 PM". */
function formatTime(date: Date): string {
  return date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** Distinct booking titles in a busy band, e.g. "Music Together, Music Lesson". */
function busyTitles(windows: RoomBusyWindow[]): string {
  return [...new Set(windows.map((w) => w.title))].join(', ');
}

function conflictSummary(conflicts: RoomBusyWindow[]): string {
  return conflicts
    .map((c) => `${formatTime(c.start)}–${formatTime(c.end)} (${c.title})`)
    .join(', ');
}

function segmentLabel(seg: RoomDaySegment): string {
  if (seg.kind === 'open') {
    return `Open ${formatTime(seg.start)}–${formatTime(seg.end)}`;
  }
  return `${busyTitles(seg.windows)} ${formatTime(seg.start)}–${formatTime(seg.end)}`;
}

/**
 * Compute display bounds for the day strip: a default 9–6 window for the
 * picked day, widened to cover any booking or the proposed slot that falls
 * outside it — so nothing is ever clipped out of view.
 */
function dayBounds(
  refDate: Date,
  proposed: { start: Date; end: Date },
  windows: RoomBusyWindow[]
): { dayStart: Date; dayEnd: Date } {
  const dayStart = new Date(refDate);
  dayStart.setHours(9, 0, 0, 0);
  const dayEnd = new Date(refDate);
  dayEnd.setHours(18, 0, 0, 0);

  const times = [
    proposed.start,
    proposed.end,
    ...windows.flatMap((w) => [w.start, w.end]),
  ];
  for (const t of times) {
    if (t.getTime() < dayStart.getTime()) dayStart.setTime(t.getTime());
    if (t.getTime() > dayEnd.getTime()) dayEnd.setTime(t.getTime());
  }
  return { dayStart, dayEnd };
}

interface RoomAvailabilityProps {
  room: RoomId;
  /** Proposed slot start (also picks the day to display). */
  start: Date;
  /** Proposed slot end. */
  end: Date;
  /** Skip this event when checking conflicts (edit flows — don't self-flag). */
  ignoreEventId?: string;
  /** Skip every window from this source, e.g. a class's own sessions. */
  ignoreSourceRef?: string;
  /**
   * The save behind this form refuses an overlap (lessons do: the server
   * checks the room). Says so, instead of offering to save anyway.
   */
  overlapRefused?: boolean;
}

/**
 * Inline availability for a room on the day of a proposed slot: a conflict
 * notice plus a day strip of open/busy bands. Classes and events may overlap
 * on purpose (setup time), so by default the notice warns and lets them save;
 * a form whose save refuses overlaps passes `overlapRefused`.
 *
 * Drop into any scheduling dialog once a date/time is picked.
 */
export function RoomAvailability({
  room,
  start,
  end,
  ignoreEventId,
  ignoreSourceRef,
  overlapRefused = false,
}: RoomAvailabilityProps) {
  const { roomScheduleState } = useRoomScheduleForDate(room, start);
  const name = useRoomName(room);

  if (
    roomScheduleState.status === 'idle' ||
    roomScheduleState.status === 'loading'
  ) {
    return <Skeleton variant="text" width="80%" />;
  }

  if (roomScheduleState.status === 'error') {
    return (
      <Typography variant="caption" color="textSecondary">
        Couldn&apos;t check {name} availability.
      </Typography>
    );
  }

  const windows = roomScheduleState.data;
  const conflicts = getRoomConflicts(
    { start, end },
    windows,
    { ignoreEventId, ignoreSourceRef }
  );
  const { dayStart, dayEnd } = dayBounds(start, { start, end }, windows);
  const strip = getDayStrip(windows, dayStart, dayEnd);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      {conflicts.length > 0 && (
        <Alert severity={overlapRefused ? 'error' : 'warning'} sx={{ py: 0.5 }}>
          {name} is already booked {conflictSummary(conflicts)}.{' '}
          {overlapRefused
            ? 'Pick another time: a booking that overlaps it won’t save.'
            : 'You can still save. Overlaps are sometimes intentional.'}
        </Alert>
      )}

      <Typography variant="caption" color="textSecondary">
        {windows.length === 0 ? (
          <>No other {name} bookings that day.</>
        ) : (
          <>
            {name}:{' '}
            {strip.map((seg, i) => (
              <span key={`${seg.kind}-${seg.start.getTime()}`}>
                {i > 0 ? ' · ' : ''}
                {segmentLabel(seg)}
              </span>
            ))}
          </>
        )}
      </Typography>
    </Box>
  );
}

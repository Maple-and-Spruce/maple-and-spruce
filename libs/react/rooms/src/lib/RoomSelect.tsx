'use client';

import { MenuItem, TextField, type SxProps, type Theme } from '@mui/material';
import { roomName, type RoomId } from '@maple/ts/domain';
import { useRooms } from '@maple/react/data/room-schedule';

type RoomSelectProps = {
  helperText?: string;
  disabled?: boolean;
  sx?: SxProps<Theme>;
} & (
  | {
      value: RoomId;
      onChange: (room: RoomId) => void;
      noneLabel?: undefined;
    }
  | {
      value: RoomId | null;
      onChange: (room: RoomId | null) => void;
      /** Offers "no room", in these words. Leave out where a room is required. */
      noneLabel: string;
    }
);

/**
 * The room picker every booking form uses. Offers the rooms in use, plus the
 * one already chosen even if it has since been retired, so opening an old
 * booking never changes its room.
 */
export function RoomSelect({
  value,
  onChange,
  noneLabel,
  helperText,
  disabled,
  sx,
}: RoomSelectProps) {
  const { roomsState } = useRooms();
  const rooms = roomsState.status === 'success' ? roomsState.data : [];
  const failed = roomsState.status === 'error';
  const waiting = roomsState.status === 'idle' || roomsState.status === 'loading';

  const options = rooms
    .filter((r) => r.active || r.id === value)
    .map((r) => ({ id: r.id, label: r.active ? r.name : `${r.name} (retired)` }));
  if (value && !options.some((o) => o.id === value)) {
    // Not loaded yet, or a Music Together section from when its room was free
    // text: that text is all there is to show.
    options.unshift({
      id: value,
      label: roomsState.status === 'success' ? value : roomName(value),
    });
  }

  return (
    <TextField
      select
      fullWidth
      label="Room"
      value={value ?? ''}
      onChange={(e) =>
        noneLabel === undefined
          ? onChange(e.target.value)
          : onChange(e.target.value || null)
      }
      disabled={disabled}
      error={failed}
      helperText={failed ? "Couldn't load the other rooms." : helperText}
      sx={sx}
      slotProps={{
        select: { displayEmpty: true },
        inputLabel: { shrink: true },
      }}
    >
      {noneLabel !== undefined && <MenuItem value="">{noneLabel}</MenuItem>}
      {options.map((o) => (
        <MenuItem key={o.id} value={o.id}>
          {o.label}
        </MenuItem>
      ))}
      {waiting && <MenuItem disabled>Loading rooms…</MenuItem>}
    </TextField>
  );
}

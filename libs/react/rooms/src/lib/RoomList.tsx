'use client';

import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  Divider,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material';
import {
  DEFAULT_LESSON_ROOM,
  errorMessageFor,
  type RequestState,
  type Room,
} from '@maple/ts/domain';

interface RoomListProps {
  roomsState: RequestState<Room[]>;
  onRename: (room: Room) => void;
  /** Retire a room, or bring one back. Rejects with the reason it can't be. */
  onSetActive: (room: Room, active: boolean) => Promise<unknown>;
}

/** The studio's rooms, for the admin Rooms page. */
export function RoomList({ roomsState, onRename, onSetActive }: RoomListProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (roomsState.status === 'idle' || roomsState.status === 'loading') {
    return (
      <Stack spacing={1} aria-busy="true">
        <Skeleton variant="rounded" height={64} />
        <Skeleton variant="rounded" height={64} />
      </Stack>
    );
  }
  if (roomsState.status === 'error') {
    return (
      <Alert severity="error">Couldn&apos;t load the rooms: {roomsState.error}</Alert>
    );
  }

  const setActive = async (room: Room, active: boolean) => {
    setBusyId(room.id);
    setError(null);
    try {
      await onSetActive(room, active);
    } catch (e) {
      setError(errorMessageFor(e, `Failed to update ${room.name}`));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Stack spacing={2}>
      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      <Card variant="outlined">
        <Stack component="ul" divider={<Divider />} sx={{ m: 0, p: 0, listStyle: 'none' }}>
          {roomsState.data.map((room) => (
            <Box
              component="li"
              key={room.id}
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: 1,
                px: 2,
                py: 1.5,
              }}
            >
              <Box sx={{ flexGrow: 1 }}>
                <Typography color={room.active ? 'textPrimary' : 'textSecondary'}>
                  {room.name}
                </Typography>
                {room.id === DEFAULT_LESSON_ROOM && (
                  <Typography variant="caption" color="textSecondary">
                    Lessons go here unless another room is picked
                  </Typography>
                )}
              </Box>
              {!room.active && <Chip size="small" label="Retired" />}
              {room.active && (
                <Button
                  size="small"
                  href={`/room-schedule?room=${encodeURIComponent(room.id)}`}
                  aria-label={`See the schedule for ${room.name}`}
                >
                  Schedule
                </Button>
              )}
              <Button
                size="small"
                onClick={() => onRename(room)}
                aria-label={`Rename ${room.name}`}
              >
                Rename
              </Button>
              {room.id !== DEFAULT_LESSON_ROOM && (
                <Button
                  size="small"
                  disabled={busyId === room.id}
                  onClick={() => void setActive(room, !room.active)}
                  aria-label={`${room.active ? 'Retire' : 'Bring back'} ${room.name}`}
                >
                  {room.active ? 'Retire' : 'Bring back'}
                </Button>
              )}
            </Box>
          ))}
        </Stack>
      </Card>
    </Stack>
  );
}

'use client';

import { useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import type { Room } from '@maple/ts/domain';
import { RoomFormDialog, RoomList } from '@maple/react/rooms';
import { useRooms } from '../../../hooks';

export default function RoomsPage() {
  const { roomsState, createRoom, updateRoom } = useRooms();
  const [formOpen, setFormOpen] = useState(false);
  const [renaming, setRenaming] = useState<Room | undefined>();

  const openForm = (room?: Room) => {
    setRenaming(room);
    setFormOpen(true);
  };

  return (
    <Box sx={{ maxWidth: 720 }}>
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 2,
          mb: 1,
        }}
      >
        <Typography variant="h4" component="h1">
          Rooms
        </Typography>
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={() => openForm()}
          disabled={roomsState.status !== 'success'}
        >
          Add room
        </Button>
      </Box>
      <Typography variant="body2" color="textSecondary" sx={{ mb: 3 }}>
        Rooms that events, lessons and classes can book. Retiring a room takes
        it out of the pickers and keeps its past bookings.
      </Typography>

      <RoomList
        roomsState={roomsState}
        onRename={openForm}
        onSetActive={(room, active) => updateRoom({ id: room.id, active })}
      />

      <RoomFormDialog
        open={formOpen}
        room={renaming}
        onClose={() => setFormOpen(false)}
        onSubmit={async (name) => {
          if (renaming) await updateRoom({ id: renaming.id, name });
          else await createRoom({ name });
        }}
      />
    </Box>
  );
}

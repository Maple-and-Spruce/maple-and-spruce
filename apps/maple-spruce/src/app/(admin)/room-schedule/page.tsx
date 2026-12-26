'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Box, Typography } from '@mui/material';
import { DEFAULT_LESSON_ROOM } from '@maple/ts/domain';
import { RoomScheduleAgenda, RoomSelect } from '@maple/react/rooms';

export default function RoomSchedulePage() {
  // useSearchParams needs a Suspense boundary on a statically rendered route.
  return (
    <Suspense>
      <RoomSchedulePageContent />
    </Suspense>
  );
}

function RoomSchedulePageContent() {
  const searchParams = useSearchParams();
  const [room, setRoom] = useState(
    searchParams.get('room') ?? DEFAULT_LESSON_ROOM
  );

  return (
    <Box sx={{ maxWidth: 720 }}>
      <Typography variant="h4" component="h1" sx={{ mb: 1 }}>
        Room Schedule
      </Typography>
      <Typography variant="body2" color="textSecondary" sx={{ mb: 3 }}>
        Every upcoming use of a room: lessons, classes, and one-off bookings,
        so you can see when it&apos;s free to plan your own.
      </Typography>

      <RoomSelect value={room} onChange={setRoom} sx={{ maxWidth: 320, mb: 3 }} />

      <RoomScheduleAgenda
        room={room}
        bookHref={`/book-room?room=${encodeURIComponent(room)}`}
      />
    </Box>
  );
}

'use client';

import { Suspense, useState, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { Alert, Box, Snackbar, Typography } from '@mui/material';
import type { CreateCalendarEventInput } from '@maple/ts/domain';
import { BookRoomForm } from '@maple/react/events';
import { useCalendarEvents } from '../../../hooks';

export default function BookRoomPage() {
  // useSearchParams needs a Suspense boundary on a statically rendered route.
  return (
    <Suspense>
      <BookRoomPageContent />
    </Suspense>
  );
}

function BookRoomPageContent() {
  const initialRoom = useSearchParams().get('room') ?? undefined;
  const { createCalendarEvent } = useCalendarEvents();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = useCallback(
    async (data: CreateCalendarEventInput) => {
      setIsSubmitting(true);
      try {
        await createCalendarEvent(data);
        setSuccessMessage(`Booked the room: ${data.title}`);
      } finally {
        setIsSubmitting(false);
      }
    },
    [createCalendarEvent]
  );

  return (
    <Box sx={{ maxWidth: 560 }}>
      <Typography variant="h4" component="h1" sx={{ mb: 1 }}>
        Book a Room
      </Typography>
      <Typography variant="body2" color="textSecondary" sx={{ mb: 3 }}>
        Reserve a room for Music Together, a private rental, or any one-off
        use. Booked time blocks the room across the portal.
      </Typography>

      <BookRoomForm
        onSubmit={handleSubmit}
        isSubmitting={isSubmitting}
        initialRoom={initialRoom}
      />

      <Snackbar
        open={!!successMessage}
        autoHideDuration={4000}
        onClose={() => setSuccessMessage(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="success" onClose={() => setSuccessMessage(null)}>
          {successMessage}
        </Alert>
      </Snackbar>
    </Box>
  );
}

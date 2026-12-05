'use client';

import {
  Card,
  CardContent,
  CardMedia,
  Typography,
  Box,
  Chip,
  Button,
} from '@mui/material';
import EventIcon from '@mui/icons-material/Event';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import PersonIcon from '@mui/icons-material/Person';
import type { PublicClass } from '@maple/ts/domain';

interface PublicClassCardProps {
  publicClass: PublicClass;
  onRegister: (classId: string) => void;
}

function formatSessionsDisplay(sessions: { dateTime: string }[]): {
  dateDisplay: string;
  timeDisplay: string;
} {
  if (!sessions || sessions.length === 0) {
    return { dateDisplay: '', timeDisplay: '' };
  }
  const sorted = [...sessions].sort(
    (a, b) => new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime()
  );

  const dateOf = (iso: string) =>
    new Date(iso).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });

  const timeOf = (iso: string) =>
    new Date(iso).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
    });

  const firstTime = timeOf(sorted[0].dateTime);
  const allSame = sorted.every((s) => timeOf(s.dateTime) === firstTime);

  if (allSame) {
    return {
      dateDisplay: sorted.map((s) => dateOf(s.dateTime)).join(', '),
      timeDisplay: firstTime,
    };
  }
  return {
    dateDisplay: sorted
      .map((s) => `${dateOf(s.dateTime)} ${timeOf(s.dateTime)}`)
      .join(', '),
    timeDisplay: 'Varies',
  };
}

function formatPrice(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

function getSpotsColor(
  remaining: number
): 'success' | 'warning' | 'error' {
  if (remaining > 5) return 'success';
  if (remaining > 0) return 'warning';
  return 'error';
}

export function PublicClassCard({
  publicClass,
  onRegister,
}: PublicClassCardProps) {
  const isFull = publicClass.spotsRemaining <= 0;

  return (
    <Card
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        opacity: isFull ? 0.7 : 1,
      }}
    >
      {publicClass.imageUrl && (
        <CardMedia
          component="img"
          height={180}
          image={publicClass.thumbnailUrl ?? publicClass.imageUrl}
          alt={publicClass.name}
        />
      )}
      <CardContent sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 1 }}>
          <Typography variant="h6" component="h2" gutterBottom>
            {publicClass.name}
          </Typography>
          <Typography variant="h6" color="primary" sx={{
            fontWeight: 600
          }}>
            {formatPrice(publicClass.priceCents)}
          </Typography>
        </Box>

        {publicClass.shortDescription && (
          <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
            {publicClass.shortDescription}
          </Typography>
        )}

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mb: 2 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <EventIcon fontSize="small" color="action" />
            <Typography variant="body2">
              {formatSessionsDisplay(publicClass.sessions).dateDisplay}
            </Typography>
          </Box>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <AccessTimeIcon fontSize="small" color="action" />
            <Typography variant="body2">
              {formatSessionsDisplay(publicClass.sessions).timeDisplay} ({publicClass.durationMinutes}{' '}
              min)
            </Typography>
          </Box>
          {publicClass.instructorName && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
              <PersonIcon fontSize="small" color="action" />
              <Typography variant="body2">
                {publicClass.instructorName}
              </Typography>
            </Box>
          )}
        </Box>

        <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
          {publicClass.skillLevel && (
            <Chip label={publicClass.skillLevel} size="small" variant="outlined" />
          )}
          {publicClass.categoryName && (
            <Chip label={publicClass.categoryName} size="small" />
          )}
        </Box>

        <Box sx={{ mt: 'auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Chip
            label={
              isFull
                ? 'Full'
                : `${publicClass.spotsRemaining} spot${publicClass.spotsRemaining === 1 ? '' : 's'} left`
            }
            size="small"
            color={getSpotsColor(publicClass.spotsRemaining)}
          />
          <Button
            variant="contained"
            size="small"
            disabled={isFull}
            onClick={() => onRegister(publicClass.id)}
          >
            {isFull ? 'Full' : 'Register'}
          </Button>
        </Box>
      </CardContent>
    </Card>
  );
}

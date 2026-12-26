'use client';

import { Alert, Box, Skeleton, Typography } from '@mui/material';
import {
  describeRegistrationActivity,
  type Registration,
  type RegistrationActivity,
  type RequestState,
} from '@maple/ts/domain';

interface RegistrationHistoryProps {
  historyState: RequestState<RegistrationActivity[]>;
  status: Registration['status'];
}

function formatDate(date: Date | string): string {
  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** Who cancelled or refunded a registration, what they chose, and when. */
export function RegistrationHistory({
  historyState,
  status,
}: RegistrationHistoryProps): React.ReactElement {
  if (historyState.status === 'idle' || historyState.status === 'loading') {
    return (
      <Box aria-busy="true" aria-label="Loading history">
        <Skeleton width="60%" />
        <Skeleton width="40%" />
      </Box>
    );
  }
  if (historyState.status === 'error') {
    return <Alert severity="error">{historyState.error}</Alert>;
  }
  if (historyState.data.length === 0) {
    const ended = status === 'cancelled' || status === 'refunded';
    return (
      <Typography variant="body2" color="textSecondary">
        {ended
          ? 'No record of who did this. It may predate this history, or have been done outside the portal.'
          : 'No cancellations or refunds.'}
      </Typography>
    );
  }
  return (
    <Box component="ul" aria-label="History" sx={{ m: 0, pl: 2.5 }}>
      {historyState.data.map((activity) => (
        <Box component="li" key={activity.id} sx={{ mb: 1 }}>
          <Typography variant="body2">
            {describeRegistrationActivity(activity)}
          </Typography>
          {activity.error && (
            <Typography variant="body2" color="error">
              {activity.error}
            </Typography>
          )}
          <Typography
            variant="caption"
            color="textSecondary"
            sx={{ overflowWrap: 'anywhere' }}
          >
            {activity.type === 'refunded-in-square' || activity.byCustomer
              ? ''
              : `${activity.actorEmail ?? activity.actorUid ?? 'Unknown'}, `}
            {formatDate(activity.at)}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

'use client';

import { Alert, Box, Button, Typography } from '@mui/material';
import type { RequestState } from '@maple/ts/domain';

/**
 * The page behind "Stop these emails" in the waitlist follow-up and the
 * day-after class email. Public: the
 * link is the key. It asks for one click instead of acting on load, because
 * mail scanners open links on their own.
 *
 * Customer copy: plain words, no em dashes.
 */
export function EmailOptOutView({
  hasToken,
  optOutState,
  onOptOut,
}: {
  /** False when the link was cut short. */
  hasToken: boolean;
  optOutState: RequestState<true>;
  onOptOut: () => void;
}) {
  return (
    <Box sx={{ maxWidth: 560, mx: 'auto', px: 2, py: 6 }}>
      <Typography
        sx={{ color: 'primary.main', fontWeight: 700, fontSize: 20, mb: 3 }}
      >
        Maple &amp; Spruce Folk Arts
      </Typography>
      <Typography variant="h4" component="h1" sx={{ mb: 2 }}>
        Class suggestions and review requests
      </Typography>
      {optOutState.status === 'success' ? (
        <Alert severity="success">
          Done. We won&apos;t send you class suggestions from our waitlists or
          ask you for reviews again.
        </Alert>
      ) : !hasToken ? (
        <Alert severity="error">
          This link is incomplete. Please open it again from your email, or
          write to katie@mapleandsprucefolkarts.com and we will take care of it.
        </Alert>
      ) : (
        <>
          <Typography sx={{ mb: 3 }}>
            We sometimes email people from a class waitlist about similar
            classes, and ask for a review after a class. Emails about classes you book, and about a spot opening on
            a waitlist you join, will still reach you.
          </Typography>
          {optOutState.status === 'error' && (
            <Alert severity="error" sx={{ mb: 3 }}>
              {optOutState.error} You can also write to
              katie@mapleandsprucefolkarts.com.
            </Alert>
          )}
          <Button
            variant="contained"
            onClick={onOptOut}
            disabled={optOutState.status === 'loading'}
          >
            {optOutState.status === 'loading' ? 'Stopping…' : 'Stop these emails'}
          </Button>
        </>
      )}
    </Box>
  );
}

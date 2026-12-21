'use client';

import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Paper,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material';
import {
  errorMessageFor,
  waitlistFollowUpEmail,
  type RequestState,
  type WaitlistFollowUp,
  type WaitlistOffer,
} from '@maple/ts/domain';
import type { SendWaitlistFollowUpResponse } from '@maple/ts/firebase/api-types';

export interface WaitlistFollowUpListProps {
  followUpsState: RequestState<WaitlistFollowUp[]>;
  /** Sending is admin-only on the server; others can look. */
  canSend: boolean;
  onSend: (
    categoryId: string,
    emails: string[]
  ) => Promise<SendWaitlistFollowUpResponse>;
}

function people(n: number): string {
  return `${n} ${n === 1 ? 'person' : 'people'}`;
}

function resultText(r: SendWaitlistFollowUpResponse): string {
  const parts = [`Emailed ${people(r.sent)}.`];
  if (r.skipped > 0) {
    parts.push(
      `Skipped ${r.skipped}: already emailed or booked, opted out, or the classes filled up.`
    );
  }
  if (r.failed > 0) {
    parts.push(`${r.failed} could not be sent and are still on the list.`);
  }
  return parts.join(' ');
}

function OfferList({ offers }: { offers: WaitlistOffer[] }) {
  return (
    <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
      {offers.map((o) => (
        <Typography component="li" variant="body2" key={o.classId} sx={{ mb: 0.5 }}>
          {o.name}
          <Typography component="span" variant="body2" color="textSecondary">
            {` · ${o.when} · ${o.price}`}
          </Typography>
        </Typography>
      ))}
    </Box>
  );
}

function FollowUpCard({
  followUp,
  canSend,
  onSend,
  onSent,
}: {
  followUp: WaitlistFollowUp;
  canSend: boolean;
  onSend: WaitlistFollowUpListProps['onSend'];
  onSent: (result: SendWaitlistFollowUpResponse) => void;
}) {
  // Everyone is ticked to start; this holds who was unticked.
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set());
  const [reviewing, setReviewing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chosen = followUp.people.filter((p) => !unticked.has(p.email));
  const preview =
    chosen.length > 0
      ? waitlistFollowUpEmail(followUp.categoryName, chosen[0])
      : null;

  const toggle = (email: string) =>
    setUnticked((current) => {
      const next = new Set(current);
      if (!next.delete(email)) next.add(email);
      return next;
    });

  const send = async () => {
    setSending(true);
    setError(null);
    try {
      const result = await onSend(
        followUp.categoryId,
        chosen.map((p) => p.email)
      );
      setReviewing(false);
      onSent(result);
    } catch (err) {
      setError(errorMessageFor(err, 'The emails could not be sent. Try again.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Paper
      component="section"
      aria-label={followUp.categoryName}
      sx={{ p: 3 }}
    >
      <Typography variant="h6" component="h2">
        {followUp.categoryName}
      </Typography>
      <Typography variant="subtitle2" sx={{ mt: 2, mb: 0.5 }}>
        Open classes
      </Typography>
      <OfferList offers={followUp.openClasses} />

      <Typography variant="subtitle2" sx={{ mt: 2 }}>
        From the waitlist
      </Typography>
      <Stack>
        {followUp.people.map((p) => (
          <FormControlLabel
            key={p.email}
            control={
              <Checkbox
                checked={!unticked.has(p.email)}
                onChange={() => toggle(p.email)}
              />
            }
            label={
              <Box sx={{ py: 0.5 }}>
                <Typography variant="body2" sx={{ wordBreak: 'break-word' }}>
                  {p.email}
                </Typography>
                <Typography variant="caption" color="textSecondary">
                  {`Waited for ${p.waitedFor} · joined ${new Date(
                    p.joinedAt
                  ).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}`}
                </Typography>
              </Box>
            }
          />
        ))}
      </Stack>

      <Button
        variant="contained"
        sx={{ mt: 2 }}
        disabled={!canSend || chosen.length === 0}
        onClick={() => setReviewing(true)}
      >
        Review email
      </Button>
      {!canSend && (
        <Typography variant="body2" color="textSecondary" sx={{ mt: 1 }}>
          Only an admin can send this.
        </Typography>
      )}

      <Dialog
        open={reviewing && preview !== null}
        onClose={sending ? undefined : () => setReviewing(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>Email {people(chosen.length)}</DialogTitle>
        {preview && (
          <DialogContent>
            {error && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {error}
              </Alert>
            )}
            <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
              Each person gets their own email. It names the class they waited
              for and leaves that class out of the list.
            </Typography>
            <Paper variant="outlined" sx={{ p: 2 }}>
              <Typography variant="body2" sx={{ mb: 2 }}>
                <strong>Subject:</strong> {preview.subject}
              </Typography>
              <Typography variant="h6" component="p" gutterBottom>
                {preview.heading}
              </Typography>
              <Typography variant="body2" sx={{ mb: 1.5 }}>
                {preview.intro}
              </Typography>
              <OfferList offers={preview.offers} />
              <Typography variant="body2" sx={{ mt: 1.5 }}>
                {preview.closing}
              </Typography>
              <Typography
                variant="caption"
                component="p"
                color="textSecondary"
                sx={{ mt: 2 }}
              >
                {preview.reason} Includes a link to stop these emails.
              </Typography>
            </Paper>
          </DialogContent>
        )}
        <DialogActions>
          <Button onClick={() => setReviewing(false)} disabled={sending}>
            Back
          </Button>
          <Button variant="contained" onClick={send} disabled={sending}>
            {sending ? 'Sending…' : `Send to ${people(chosen.length)}`}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}

/**
 * Past waitlisters and the open classes to tell them about, one card per
 * class category. Katie unticks anyone she would rather not email, reads the
 * email, and sends it. Each signup gets one of these, ever.
 */
export function WaitlistFollowUpList({
  followUpsState,
  canSend,
  onSend,
}: WaitlistFollowUpListProps) {
  const [result, setResult] = useState<SendWaitlistFollowUpResponse | null>(null);

  let body;
  if (followUpsState.status === 'error') {
    body = <Alert severity="error">{followUpsState.error}</Alert>;
  } else if (followUpsState.status !== 'success') {
    body = (
      <Stack spacing={3} aria-busy="true" aria-label="Loading waitlist follow-ups">
        <Skeleton variant="rounded" height={260} />
        <Skeleton variant="rounded" height={260} />
      </Stack>
    );
  } else if (followUpsState.data.length === 0) {
    body = (
      <Paper sx={{ p: 4, textAlign: 'center' }}>
        <Typography>No one to follow up with right now.</Typography>
        <Typography variant="body2" color="textSecondary" sx={{ mt: 0.5 }}>
          People from a past waitlist show up here when a class in the same
          category has open spots.
        </Typography>
      </Paper>
    );
  } else {
    body = (
      <Stack spacing={3}>
        {followUpsState.data.map((f) => (
          <FollowUpCard
            key={f.categoryId}
            followUp={f}
            canSend={canSend}
            onSend={onSend}
            onSent={setResult}
          />
        ))}
      </Stack>
    );
  }

  return (
    <>
      {result && (
        <Alert
          severity={result.failed > 0 ? 'warning' : result.sent > 0 ? 'success' : 'info'}
          onClose={() => setResult(null)}
          sx={{ mb: 3 }}
        >
          {resultText(result)}
        </Alert>
      )}
      {body}
    </>
  );
}

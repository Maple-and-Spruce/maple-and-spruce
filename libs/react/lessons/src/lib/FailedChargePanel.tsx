'use client';

/**
 * FailedChargePanel — a card charge that did not go through, and what to do
 * about it, in place of the next lessons.
 *
 * It replaces them on purpose. The failed charge still holds its lessons, so
 * "the next 4" would be the four *after* them, with a Charge button straight
 * under "declined".
 *
 * The two kinds of failure get different ways out. After a decline nothing was
 * taken, so the family can try another card or have an invoice. When Square
 * never answered, the money may have moved: trying again finds out without
 * taking it twice, and an invoice could collect it twice, so none is offered.
 */
import { useState } from 'react';
import {
  Alert,
  AlertTitle,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import {
  SCHEDULE_TIME_ZONE,
  chargeMayHaveGoneThrough,
  type LessonScheduledCharge,
} from '@maple/ts/domain';

export interface FailedChargePanelProps {
  charge: Pick<
    LessonScheduledCharge,
    'amountCents' | 'status' | 'failure' | 'lastError'
  >;
  /** The dates of the lessons it pays for. */
  lessonDates: Date[];
  /** The linked card, described; undefined when there is none. */
  cardLabel?: string;
  /** Why the server would refuse a card charge, such as an inactive student. */
  chargeBlocked?: string;
  /** What an invoice for the same lessons would come to; 0 when it cannot be sent. */
  invoiceCents: number;
  busy: boolean;
  /** Why the last thing tried from here did not work. */
  error?: string | null;
  now?: Date;
  onTryAgain: () => void;
  onInvoiceInstead: () => void;
  /** Read the charge again, for one still being processed. */
  onCheckAgain: () => void;
  /** Opens Settings, where another card is linked. */
  onChangeCard: () => void;
}

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function dateList(dates: Date[]): string {
  const labels = dates.map((date) =>
    date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      timeZone: SCHEDULE_TIME_ZONE,
    })
  );
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

export function FailedChargePanel({
  charge,
  lessonDates,
  cardLabel,
  chargeBlocked,
  invoiceCents,
  busy,
  error,
  now = new Date(),
  onTryAgain,
  onInvoiceInstead,
  onCheckAgain,
  onChangeCard,
}: FailedChargePanelProps) {
  /** Money moves only after a second, deliberate press. */
  const [confirming, setConfirming] = useState<'card' | 'invoice' | null>(null);

  const amount = money(charge.amountCents);
  const forLessons = lessonDates.length > 0 ? ` for ${dateList(lessonDates)}` : '';
  const processing = charge.status === 'charging';
  const unsure = chargeMayHaveGoneThrough(charge);

  if (processing) {
    return (
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Alert severity="info" sx={{ mb: 2 }}>
          <AlertTitle>This payment is still being processed</AlertTitle>
          {`${amount}${forLessons}. Do not charge it again.`}
        </Alert>
        <Button variant="outlined" disabled={busy} onClick={onCheckAgain}>
          Check again
        </Button>
      </Paper>
    );
  }

  // The charge's own failure is what the panel already says.
  const repeatsTheReason =
    error?.includes(charge.lastError || '\u0000') || error?.includes('did not confirm');

  let title = 'The payment did not go through';
  if (charge.failure === 'declined') title = 'The card was declined';
  if (unsure) title = 'This payment was not confirmed';

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Alert severity={unsure ? 'warning' : 'error'} sx={{ mb: 2 }}>
        <AlertTitle>{title}</AlertTitle>
        {unsure
          ? `${amount}${forLessons} may or may not have been taken. Try again to find out: it cannot charge twice.`
          : `${amount}${forLessons} was not taken.${
              lessonDates.some((d) => d > now) ? ' The lessons are still booked.' : ''
            }`}
        {!unsure && charge.lastError && (
          <Typography variant="body2" sx={{ mt: 1 }}>
            {charge.lastError}
          </Typography>
        )}
      </Alert>

      {error && !repeatsTheReason && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      <Stack spacing={1.5} sx={{ alignItems: 'flex-start' }}>
        {cardLabel && chargeBlocked && <Typography>{chargeBlocked}</Typography>}
        {cardLabel ? (
          <Button
            variant="contained"
            size="large"
            disabled={busy || Boolean(chargeBlocked)}
            onClick={() => setConfirming('card')}
          >
            {`Try again on ${cardLabel}`}
          </Button>
        ) : (
          <Typography>No card on file.</Typography>
        )}
        {!unsure && (
          <>
            <Button disabled={busy} onClick={onChangeCard}>
              Use a different card
            </Button>
            {invoiceCents > 0 && (
              <Button disabled={busy} onClick={() => setConfirming('invoice')}>
                Send an invoice instead
              </Button>
            )}
          </>
        )}
        {unsure && (
          <Typography variant="body2" color="textSecondary">
            Before cancelling it or sending an invoice, look for this payment in
            Square.
          </Typography>
        )}
      </Stack>

      <Dialog open={confirming !== null} onClose={() => setConfirming(null)}>
        <DialogTitle>
          {confirming === 'card'
            ? `Charge ${amount} to ${cardLabel}?`
            : `Send an invoice for ${money(invoiceCents)}?`}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {confirming === 'card'
              ? `For the same lessons${forLessons ? `, ${dateList(lessonDates)}` : ''}.`
              : 'This cancels the card charge, then Square emails the family an invoice for the same lessons.'}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(null)}>Back</Button>
          <Button
            variant="contained"
            disabled={busy}
            onClick={() => {
              const action = confirming;
              setConfirming(null);
              if (action === 'card') onTryAgain();
              if (action === 'invoice') onInvoiceInstead();
            }}
          >
            {confirming === 'card' ? `Charge ${amount}` : 'Send invoice'}
          </Button>
        </DialogActions>
      </Dialog>
    </Paper>
  );
}

/**
 * Cancel Registration Widget: the website's /cancel page.
 *
 * A customer types their confirmation number and the email they booked with
 * (the confirmation page and email link here with `?confirmation=` filled in).
 *
 * - Before the free cancellation date (two weeks before the class): what they
 *   booked and paid, and "Cancel registration". A confirm step asks why
 *   ("Prefer not to say" is an answer), then it is cancelled and refunded in
 *   full there and then. Anything unusual (the server decides) goes to Katie
 *   to finish, and the page says so.
 * - After it: what they booked and how to reach Katie, and not a word about
 *   cancelling. People can still ask her through the usual channels.
 * - Already cancelled or refunded: says so.
 * - No match: a neutral "couldn't find it" that reveals nothing.
 *
 * Class registrations only. Music Together has its own manage page.
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Link,
  MenuItem,
  Stack,
  TextField,
  ThemeProvider,
  Typography,
} from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlined';
import { theme } from '@maple/react/theme';
import { FreeCancellationNote } from '@maple/react/registrations';
import {
  CANCELLATION_REASONS,
  formatCentsAsDollars,
  normalizeConfirmationNumber,
  parseCancellationReason,
  type CancellationReason,
} from '@maple/ts/domain';
import type {
  CancelOwnRegistrationRequest,
  CancelOwnRegistrationResponse,
  LookupRegistrationForCancellationRequest,
  LookupRegistrationForCancellationResponse,
} from '@maple/ts/firebase/api-types';
import { getWidgetFunctions, routeCallable } from './firebase-init';
import { warmup } from './lib/warmup';

const KATIE_EMAIL = 'katie@mapleandsprucefolkarts.com';

export interface CancelRegistrationWidgetProps {
  /** Firebase env for the callable functions ('dev' | 'prod' | 'emulator'). */
  env: string;
  /** Override the confirmation number (defaults to `?confirmation=`). */
  confirmationNumber?: string;
}

type Found = Extract<LookupRegistrationForCancellationResponse, { found: true }>;

type View =
  | { status: 'form' }
  | { status: 'looking' }
  | { status: 'notFound' }
  | { status: 'found'; registration: Found }
  | { status: 'confirming'; registration: Found }
  | { status: 'cancelling'; registration: Found }
  | { status: 'done'; registration: Found; result: CancelOwnRegistrationResponse };

const STATUS_LABEL: Record<Found['status'], string> = {
  confirmed: 'Confirmed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

function confirmationFromUrl(): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('confirmation') ?? '';
}

function formatStartsAt(iso: string | undefined): string | undefined {
  if (!iso) return undefined;
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/New_York',
  }).format(new Date(iso));
}

/** What they booked, when, what they paid and where it stands. */
function RegistrationSummary({ registration }: { registration: Found }) {
  const when = formatStartsAt(registration.startsAt);
  const rows: Array<[string, string]> = [
    ['Paid', formatCentsAsDollars(registration.amountPaidCents)],
    ...(registration.refundedCents > 0
      ? [
          ['Refunded', formatCentsAsDollars(registration.refundedCents)] as [
            string,
            string,
          ],
        ]
      : []),
    ['Status', STATUS_LABEL[registration.status]],
  ];
  return (
    <Box sx={{ mb: 2 }}>
      <Typography variant="h6">{registration.className}</Typography>
      {when && (
        <Typography variant="body1" color="textSecondary">
          {when}
        </Typography>
      )}
      <Box
        component="dl"
        sx={{
          display: 'grid',
          gridTemplateColumns: 'max-content 1fr',
          columnGap: 2,
          rowGap: 0.5,
          mt: 1.5,
          mb: 0,
        }}
      >
        {rows.map(([label, value]) => (
          <Fragment key={label}>
            <Typography component="dt" variant="body2" color="textSecondary">
              {label}
            </Typography>
            <Typography component="dd" variant="body2" sx={{ m: 0 }}>
              {value}
            </Typography>
          </Fragment>
        ))}
      </Box>
    </Box>
  );
}

/** What pressing "Yes" will do, before they press it. */
function confirmText(registration: Found): string {
  if (registration.cancelledBy === 'katie') {
    return 'This one needs Katie to finish it. She will cancel it, send your full refund, and email you when the refund is on its way.';
  }
  return registration.amountPaidCents > 0
    ? `We will refund ${formatCentsAsDollars(registration.amountPaidCents)} to the way you paid, and your spot will open up for someone else.`
    : 'Your spot will open up for someone else. Nothing was paid, so there is nothing to refund.';
}

/** What actually happened, from the server's answer. */
function resultText(
  result: CancelOwnRegistrationResponse,
  className: string
): { title: string; body: string } {
  switch (result.outcome) {
    case 'cancelled':
      return {
        title: 'Your registration is cancelled',
        body:
          result.refundedCents > 0
            ? `${formatCentsAsDollars(result.refundedCents)} for ${className} is on its way back to the way you paid. Cards usually take 5 to 10 business days. We emailed you a confirmation.`
            : `Your spot in ${className} has been released. We emailed you a confirmation.`,
      };
    case 'requested':
      return {
        title: 'Katie will finish this for you',
        body:
          result.refundedCents > 0
            ? `${formatCentsAsDollars(result.refundedCents)} is on its way back to you, but the rest of the refund did not go through. Katie has your cancellation for ${className} and will send the rest.`
            : `Your cancellation for ${className} is with Katie. You asked in time, so you will get a full refund. She will email you when it is on its way.`,
      };
    case 'in-progress':
      return {
        title: 'We are still working on it',
        body: `Your cancellation for ${className} is not finished yet. Look it up again in a few minutes to see where it stands.`,
      };
  }
}

function ContactKatie({ children }: { children: string }) {
  return (
    <Typography variant="body2" color="textSecondary">
      {children}{' '}
      <Link href={`mailto:${KATIE_EMAIL}`} color="primary">
        {KATIE_EMAIL}
      </Link>{' '}
      or call <Link href="tel:+13043144506">304-314-4506</Link>.
    </Typography>
  );
}

export function CancelRegistrationWidget({
  env,
  confirmationNumber: confirmationProp,
}: CancelRegistrationWidgetProps) {
  const functions = useMemo(() => getWidgetFunctions(env), [env]);
  // Starts the same on Webflow's server render (no URL there) and on the
  // browser's first render, or React reports a hydration mismatch (#418).
  // The `?confirmation=` from the email link is filled in after mount.
  const [confirmation, setConfirmation] = useState(confirmationProp ?? '');
  useEffect(() => {
    if (confirmationProp !== undefined) return;
    const fromUrl = confirmationFromUrl();
    // Never overwrite something the customer has already started typing.
    if (fromUrl) setConfirmation((current) => current || fromUrl);
  }, [confirmationProp]);
  const [email, setEmail] = useState('');
  const [view, setView] = useState<View>({ status: 'form' });
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState<CancellationReason | ''>('');
  const [reasonMissing, setReasonMissing] = useState(false);

  const canLookUp = confirmation.trim().length > 0 && email.trim().length > 0;

  const handleLookup = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canLookUp) return;
      setError(null);
      setView({ status: 'looking' });
      try {
        const lookup = routeCallable<
          LookupRegistrationForCancellationRequest,
          LookupRegistrationForCancellationResponse
        >(functions, 'publicSite', 'lookupRegistrationForCancellation');
        const { data } = await lookup({
          confirmationNumber: normalizeConfirmationNumber(confirmation),
          email: email.trim(),
        });
        if (data.found && data.freeCancellationUntil) {
          void warmup(functions, 'registrationPayments/cancelOwnRegistration');
        }
        setView(
          data.found
            ? { status: 'found', registration: data }
            : { status: 'notFound' }
        );
      } catch {
        setError('Something went wrong looking that up. Please try again.');
        setView({ status: 'form' });
      }
    },
    [canLookUp, confirmation, email, functions]
  );

  const handleCancel = useCallback(
    async (registration: Found) => {
      if (!reason) {
        setReasonMissing(true);
        return;
      }
      setError(null);
      setView({ status: 'cancelling', registration });
      try {
        const cancel = routeCallable<
          CancelOwnRegistrationRequest,
          CancelOwnRegistrationResponse
        >(functions, 'registrationPayments', 'cancelOwnRegistration');
        const { data } = await cancel({
          confirmationNumber: normalizeConfirmationNumber(confirmation),
          email: email.trim(),
          reason,
        });
        setView({ status: 'done', registration, result: data });
      } catch {
        // The answer may have been lost after it went through, so do not say
        // that nothing happened. Looking it up again shows the truth.
        setError(
          `We could not tell if that went through. Find your registration again to see where it stands, or email ${KATIE_EMAIL}.`
        );
        setView({ status: 'form' });
      }
    },
    [confirmation, email, functions, reason]
  );

  const startOver = () => {
    setError(null);
    setView({ status: 'form' });
  };

  return (
    <ThemeProvider theme={theme}>
      <Box sx={{ width: '100%', maxWidth: 520, mx: 'auto' }}>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}

        {(view.status === 'form' || view.status === 'looking') && (
          <Box component="form" onSubmit={handleLookup} noValidate>
            <Typography variant="h6" gutterBottom>
              Find your registration
            </Typography>
            <Typography variant="body2" color="textSecondary" sx={{ mb: 3 }}>
              Your confirmation number is in your confirmation email and starts
              with MS-.
            </Typography>
            <Stack spacing={2}>
              <TextField
                label="Confirmation number"
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                placeholder="MS-XXXXXX"
                autoComplete="off"
                required
                fullWidth
                slotProps={{ htmlInput: { 'aria-label': 'Confirmation number' } }}
              />
              <TextField
                label="Email you registered with"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                required
                fullWidth
                slotProps={{ htmlInput: { 'aria-label': 'Email you registered with' } }}
              />
              <Button
                type="submit"
                variant="contained"
                color="primary"
                disabled={!canLookUp || view.status === 'looking'}
                startIcon={
                  view.status === 'looking' ? (
                    <CircularProgress size={18} color="inherit" />
                  ) : undefined
                }
              >
                {view.status === 'looking' ? 'Looking…' : 'Find registration'}
              </Button>
            </Stack>
          </Box>
        )}

        {view.status === 'notFound' && (
          <Box>
            <Alert severity="info" sx={{ mb: 2 }}>
              We couldn&apos;t find a registration with that confirmation
              number and email. Check both against your confirmation email.
            </Alert>
            <Box sx={{ mb: 2 }}>
              <ContactKatie>Still stuck? Reach Katie at</ContactKatie>
            </Box>
            <Button variant="outlined" onClick={startOver}>
              Try again
            </Button>
          </Box>
        )}

        {view.status === 'found' && (
          <Box>
            <RegistrationSummary registration={view.registration} />

            {view.registration.cancellationRequested ? (
              <Alert severity="success" sx={{ mb: 2 }}>
                Your cancellation is with Katie. She will email you when your
                refund is on its way.
              </Alert>
            ) : view.registration.freeCancellationUntil ? (
              <>
                <FreeCancellationNote
                  variant="checkout"
                  deadline={new Date(view.registration.freeCancellationUntil)}
                />
                <Button
                  variant="contained"
                  color="primary"
                  fullWidth
                  onClick={() => {
                    setReason('');
                    setReasonMissing(false);
                    setView({
                      status: 'confirming',
                      registration: view.registration,
                    });
                  }}
                  sx={{ mb: 2 }}
                >
                  Cancel registration
                </Button>
              </>
            ) : null}

            <ContactKatie>Questions about your registration? Reach Katie at</ContactKatie>
          </Box>
        )}

        {(view.status === 'confirming' || view.status === 'cancelling') && (
          <Box role="group" aria-labelledby="cancel-confirm-title">
            <RegistrationSummary registration={view.registration} />
            <Typography
              id="cancel-confirm-title"
              variant="subtitle1"
              component="h3"
              sx={{ fontWeight: 600 }}
            >
              Cancel this registration?
            </Typography>
            <Typography variant="body1" sx={{ mb: 2 }}>
              {confirmText(view.registration)}
            </Typography>
            <TextField
              select
              fullWidth
              required
              label="Why are you cancelling?"
              value={reason}
              onChange={(e) => {
                setReason(parseCancellationReason(e.target.value) ?? '');
                setReasonMissing(false);
              }}
              disabled={view.status === 'cancelling'}
              error={reasonMissing}
              helperText={reasonMissing ? 'Please choose one' : undefined}
              sx={{ mb: 2 }}
            >
              {CANCELLATION_REASONS.map(({ value, label }) => (
                <MenuItem key={value} value={value}>
                  {label}
                </MenuItem>
              ))}
            </TextField>
            <Stack spacing={1.5}>
              <Button
                variant="contained"
                color="primary"
                fullWidth
                disabled={view.status === 'cancelling'}
                onClick={() => handleCancel(view.registration)}
                startIcon={
                  view.status === 'cancelling' ? (
                    <CircularProgress size={18} color="inherit" />
                  ) : undefined
                }
              >
                {view.status === 'cancelling' ? 'Cancelling…' : 'Yes, cancel it'}
              </Button>
              <Button
                variant="outlined"
                fullWidth
                disabled={view.status === 'cancelling'}
                onClick={() =>
                  setView({ status: 'found', registration: view.registration })
                }
              >
                Keep my registration
              </Button>
            </Stack>
          </Box>
        )}

        {view.status === 'done' && (
          <Box role="status" sx={{ textAlign: 'center', py: 2 }}>
            {view.result.outcome !== 'in-progress' && (
              <CheckCircleOutlineIcon color="primary" sx={{ fontSize: 48, mb: 1 }} />
            )}
            <Typography variant="h6" gutterBottom>
              {resultText(view.result, view.registration.className).title}
            </Typography>
            <Typography variant="body1" sx={{ mb: 2 }}>
              {resultText(view.result, view.registration.className).body}
            </Typography>
            {view.result.outcome === 'in-progress' && (
              <Button variant="outlined" onClick={startOver} sx={{ mb: 2 }}>
                Find it again
              </Button>
            )}
            <ContactKatie>Questions? Reach Katie at</ContactKatie>
          </Box>
        )}
      </Box>
    </ThemeProvider>
  );
}

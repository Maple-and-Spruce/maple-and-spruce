'use client';

import { useMemo, useRef, useState } from 'react';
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
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Skeleton,
  TextField,
  Typography,
} from '@mui/material';
import {
  MOVE_NOTE_MAX_LENGTH,
  errorMessageFor,
  formatMoveDate,
  movePriceDifferenceCents,
  refundableAmountCents,
  type Registration,
  type RequestState,
} from '@maple/ts/domain';
import type { RegistrationMoveTarget } from '@maple/ts/firebase/api-types';

export interface MoveChoice {
  targetClassId: string;
  emailCustomer: boolean;
  note?: string;
}

export interface MoveRegistrationDialogProps {
  registration: Registration;
  /** The class it is on now, with its date. */
  fromLabel: string;
  targetsState: RequestState<RegistrationMoveTarget[]>;
  onMove: (choice: MoveChoice, target: RegistrationMoveTarget) => Promise<void>;
  onClose: () => void;
}

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function spots(count: number): string {
  return `${count} spot${count === 1 ? '' : 's'}`;
}

function targetDate(target: RegistrationMoveTarget): string {
  const more = target.sessionCount - 1;
  return `${formatMoveDate(target.startsAt)}${more > 0 ? ` (+${more} more)` : ''}`;
}

/** What the price difference is, in words. Nothing is charged for it. */
function priceLine(
  registration: Registration,
  target: RegistrationMoveTarget
): string {
  const difference = movePriceDifferenceCents(registration, target.priceCents);
  const paid = formatCents(registration.subtotalCents);
  if (difference === 0) return `Same price: ${paid} before tax.`;
  const newPrice = formatCents(target.priceCents * registration.quantity);
  return (
    `The new class costs ${formatCents(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} ` +
    `(${newPrice}, and ${paid} was paid, both before tax). ` +
    'Nothing is charged or refunded. Settle it separately if you want to.'
  );
}

function TargetPicker({
  targetsState,
  onPick,
}: {
  targetsState: RequestState<RegistrationMoveTarget[]>;
  onPick: (target: RegistrationMoveTarget) => void;
}): React.ReactElement {
  const [search, setSearch] = useState('');
  const targets = useMemo(() => {
    const all = targetsState.status === 'success' ? targetsState.data : [];
    const wanted = search.trim().toLowerCase();
    return wanted
      ? all.filter((t) => t.name.toLowerCase().includes(wanted))
      : all;
  }, [targetsState, search]);

  if (targetsState.status === 'idle' || targetsState.status === 'loading') {
    return (
      <Box aria-busy="true" aria-label="Loading classes">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} height={56} />
        ))}
      </Box>
    );
  }
  if (targetsState.status === 'error') {
    return <Alert severity="error">{targetsState.error}</Alert>;
  }
  if (targetsState.data.length === 0) {
    return (
      <Typography variant="body2" color="textSecondary">
        No upcoming class has room for this registration.
      </Typography>
    );
  }
  return (
    <>
      <TextField
        label="Search classes"
        size="small"
        fullWidth
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        sx={{ mt: 1 }}
      />
      {targets.length === 0 ? (
        <Typography variant="body2" color="textSecondary" sx={{ mt: 2 }}>
          No class matches that search.
        </Typography>
      ) : (
        <List aria-label="Classes with open spots">
          {targets.map((target) => (
            <ListItem key={target.classId} disablePadding divider>
              <ListItemButton onClick={() => onPick(target)}>
                <ListItemText
                  primary={target.name}
                  secondary={`${targetDate(target)} · ${spots(target.openSpots)} open · ${formatCents(target.priceCents)}`}
                />
              </ListItemButton>
            </ListItem>
          ))}
        </List>
      )}
    </>
  );
}

/**
 * Move a registration to another class: pick the class, then confirm exactly
 * what will happen. No money moves.
 */
export function MoveRegistrationDialog({
  registration,
  fromLabel,
  targetsState,
  onMove,
  onClose,
}: MoveRegistrationDialogProps): React.ReactElement {
  const email = registration.customerEmail?.trim();
  const [target, setTarget] = useState<RegistrationMoveTarget | null>(null);
  const [emailCustomer, setEmailCustomer] = useState(Boolean(email));
  const [note, setNote] = useState('');
  const [moveState, setMoveState] = useState<RequestState<void>>({
    status: 'idle',
  });
  // Set at once, unlike state: two clicks in one frame must send one move.
  const sending = useRef(false);
  const isMoving = moveState.status === 'loading';
  const noteTooLong = note.length > MOVE_NOTE_MAX_LENGTH;
  const { quantity } = registration;

  const handleMove = async (chosen: RegistrationMoveTarget): Promise<void> => {
    if (sending.current) return;
    sending.current = true;
    setMoveState({ status: 'loading' });
    try {
      await onMove(
        {
          targetClassId: chosen.classId,
          emailCustomer,
          ...(note.trim() && { note: note.trim() }),
        },
        chosen
      );
    } catch (error) {
      setMoveState({
        status: 'error',
        error: errorMessageFor(error, 'Failed to move the registration'),
      });
    } finally {
      sending.current = false;
    }
  };

  return (
    <Dialog
      open
      onClose={isMoving ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      aria-labelledby="move-registration-title"
    >
      <DialogTitle id="move-registration-title">
        {target ? 'Move this registration?' : 'Move to another class'}
      </DialogTitle>
      <DialogContent>
        {!target ? (
          <>
            <Typography variant="body2" color="textSecondary">
              Now on {fromLabel}. Upcoming classes with {spots(quantity)} or
              more open:
            </Typography>
            <TargetPicker targetsState={targetsState} onPick={setTarget} />
          </>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {moveState.status === 'error' && (
              <Alert severity="error">{moveState.error}</Alert>
            )}
            <Box component="ul" aria-label="What will happen" sx={{ m: 0, pl: 2.5 }}>
              <Typography component="li" variant="body2">
                {registration.customerName} is taken off {fromLabel}, with no
                refund.
              </Typography>
              <Typography component="li" variant="body2">
                {quantity > 1 ? `All ${spots(quantity)} are` : 'A spot is'}{' '}
                reserved on {target.name}, {targetDate(target)}.
              </Typography>
              <Typography component="li" variant="body2">
                The payment of{' '}
                {formatCents(refundableAmountCents(registration))} moves to the
                new class. Instructor pay follows it.
              </Typography>
            </Box>
            <Alert severity="info">{priceLine(registration, target)}</Alert>
            <TextField
              label="Note (optional)"
              placeholder="Only staff see this"
              size="small"
              fullWidth
              multiline
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={isMoving}
              error={noteTooLong}
              helperText={
                noteTooLong
                  ? `Keep it to ${MOVE_NOTE_MAX_LENGTH} characters`
                  : 'Added to the staff notes on both registrations'
              }
              slotProps={{ inputLabel: { shrink: true } }}
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={emailCustomer}
                  onChange={(e) => setEmailCustomer(e.target.checked)}
                  disabled={!email || isMoving}
                />
              }
              label={
                email
                  ? `Email the customer their new date (${email})`
                  : 'No email address to write to'
              }
            />
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        {target ? (
          <>
            <Button
              onClick={() => {
                setTarget(null);
                setMoveState({ status: 'idle' });
              }}
              disabled={isMoving}
            >
              Back
            </Button>
            <Button
              variant="contained"
              onClick={() => void handleMove(target)}
              disabled={isMoving || noteTooLong}
            >
              {isMoving ? 'Moving…' : 'Move registration'}
            </Button>
          </>
        ) : (
          <Button onClick={onClose}>Close</Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

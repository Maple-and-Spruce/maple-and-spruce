'use client';

import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  IconButton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import {
  WORK_SHIFT_KIND_LABELS,
  WORK_SHIFT_PIN_LENGTH,
  formatPayPeriod,
  formatWorkMinutes,
  formatWorkShiftDate,
  groupWorkShiftsByPayPeriod,
  totalWorkShiftMinutes,
  workShiftDuration,
  type RequestState,
  type StaffWorkShift,
  type WorkShiftInput,
} from '@maple/ts/domain';
import { ShiftDialogs, shiftHours, shiftLabel } from './ShiftDialogs';
import { ShiftForm } from './ShiftForm';

export interface MyHoursViewProps {
  /** `idle` until a PIN is tried; `success` once it is right. */
  shiftsState: RequestState<StaffWorkShift[]>;
  onUnlock: (pin: string) => Promise<void>;
  onLock: () => void;
  onSave: (shift: WorkShiftInput, id?: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

/** The page is left open on a shared laptop, so it locks itself. */
export const MY_HOURS_IDLE_MS = 5 * 60_000;

/** Staff type in their hours here with a PIN, and nothing else to sign in to. */
export function MyHoursView(props: MyHoursViewProps) {
  return (
    <Box sx={{ maxWidth: 520, mx: 'auto', px: 2, py: { xs: 3, sm: 6 } }}>
      {props.shiftsState.status === 'success' ? (
        <Hours {...props} shifts={props.shiftsState.data} />
      ) : (
        <PinForm {...props} />
      )}
    </Box>
  );
}

function PinForm({ shiftsState, onUnlock }: MyHoursViewProps) {
  const [pin, setPin] = useState('');
  const isChecking = shiftsState.status === 'loading';

  const tryPin = async (entered: string) => {
    await onUnlock(entered);
    // Still here means it was wrong: clear it for the next try.
    setPin('');
  };

  return (
    <Stack spacing={3} sx={{ maxWidth: 320, mx: 'auto', textAlign: 'center' }}>
      <Typography variant="h4" component="h1">
        Your hours
      </Typography>
      <TextField
        autoFocus
        label="PIN"
        value={pin}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '').slice(0, WORK_SHIFT_PIN_LENGTH);
          setPin(digits);
          // The last digit is the submit button.
          if (digits.length === WORK_SHIFT_PIN_LENGTH) void tryPin(digits);
        }}
        slotProps={{
          htmlInput: {
            // Not `disabled`, which would drop focus and make a second try need a click.
            readOnly: isChecking,
            inputMode: 'numeric',
            autoComplete: 'off',
            // Masked with CSS, not type="password", so the browser never
            // offers to save it.
            style: {
              WebkitTextSecurity: 'disc',
              textAlign: 'center',
              fontSize: 28,
              letterSpacing: 10,
            } as React.CSSProperties,
          },
        }}
      />
      <Typography aria-live="polite" color="textSecondary">
        {isChecking ? 'Checking…' : `Enter your ${WORK_SHIFT_PIN_LENGTH}-digit PIN`}
      </Typography>
      {shiftsState.status === 'error' && <Alert severity="error">{shiftsState.error}</Alert>}
    </Stack>
  );
}

function Hours({
  shifts,
  onLock,
  onSave,
  onDelete,
}: MyHoursViewProps & { shifts: StaffWorkShift[] }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [editing, setEditing] = useState<StaffWorkShift | null>(null);
  const [deleting, setDeleting] = useState<StaffWorkShift | null>(null);

  useEffect(() => {
    let timer = setTimeout(onLock, MY_HOURS_IDLE_MS);
    const restart = () => {
      clearTimeout(timer);
      timer = setTimeout(onLock, MY_HOURS_IDLE_MS);
    };
    window.addEventListener('pointerdown', restart);
    window.addEventListener('keydown', restart);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', restart);
      window.removeEventListener('keydown', restart);
    };
  }, [onLock]);

  return (
    <Stack spacing={3}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="h4" component="h1">
          Your hours
        </Typography>
        <Button onClick={onLock}>Done</Button>
      </Stack>

      <Card variant="outlined">
        <CardContent>
          <Typography variant="h6" component="h2" sx={{ mb: 2 }}>
            Add a shift
          </Typography>
          <ShiftForm
            submitLabel="Save shift"
            onSubmit={async (shift) => {
              setSaved(null);
              await onSave(shift);
              setSaved(`Saved ${shiftLabel(shift)}.`);
            }}
          />
          {saved && (
            <Alert severity="success" sx={{ mt: 2 }}>
              {saved}
            </Alert>
          )}
        </CardContent>
      </Card>

      {shifts.length === 0 && (
        <Typography color="textSecondary">No shifts this pay period or last.</Typography>
      )}
      {groupWorkShiftsByPayPeriod(shifts).map((group) => (
        <Box key={group.period.start} component="section">
          <Stack direction="row" sx={{ justifyContent: 'space-between', mb: 1 }}>
            <Typography variant="h6" component="h2">
              {formatPayPeriod(group.period)}
            </Typography>
            <Typography variant="h6" component="p">
              {formatWorkMinutes(totalWorkShiftMinutes(group.shifts))}
            </Typography>
          </Stack>
          <Card variant="outlined">
            <Stack divider={<Divider />}>
              {group.shifts.map((shift) => (
                <Stack key={shift.id} direction="row" spacing={1} sx={{ p: 2, alignItems: 'center' }}>
                  <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Typography>
                      {formatWorkShiftDate(shift.date)} · {WORK_SHIFT_KIND_LABELS[shift.kind]} ·{' '}
                      {formatWorkMinutes(workShiftDuration(shift))}
                    </Typography>
                    <Typography variant="body2" color="textSecondary">
                      {shiftHours(shift)}
                    </Typography>
                    {shift.note && (
                      <Typography variant="body2" color="textSecondary" sx={{ overflowWrap: 'anywhere' }}>
                        {shift.note}
                      </Typography>
                    )}
                  </Box>
                  {shift.status === 'pending' ? (
                    <Stack direction="row">
                      <IconButton
                        aria-label={`Change ${shiftLabel(shift)}`}
                        onClick={() => setEditing(shift)}
                      >
                        <EditIcon />
                      </IconButton>
                      <IconButton
                        aria-label={`Delete ${shiftLabel(shift)}`}
                        onClick={() => setDeleting(shift)}
                      >
                        <DeleteIcon />
                      </IconButton>
                    </Stack>
                  ) : (
                    <Chip size="small" color="success" variant="outlined" label="Approved" />
                  )}
                </Stack>
              ))}
            </Stack>
          </Card>
        </Box>
      ))}
      <Typography variant="body2" color="textSecondary">
        Lessons are added for you and don&apos;t show here. To change an approved shift, ask David or
        Katie.
      </Typography>
      <ShiftDialogs
        editing={editing}
        deleting={deleting}
        onClose={() => {
          setEditing(null);
          setDeleting(null);
        }}
        onSave={onSave}
        onDelete={onDelete}
      />
    </Stack>
  );
}

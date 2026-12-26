'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  Skeleton,
  Stack,
  Typography,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import {
  WORK_SHIFT_KINDS,
  WORK_SHIFT_KIND_LABELS,
  errorMessageFor,
  formatPayPeriod,
  formatWorkMinutes,
  formatWorkShiftDate,
  groupWorkShiftsByPayPeriod,
  totalWorkShiftMinutes,
  workShiftDuration,
  workShiftRateCents,
  type RequestState,
  type WorkShift,
  type WorkShiftInput,
} from '@maple/ts/domain';
import type { GetWorkShiftsResponse } from '@maple/ts/firebase/api-types';
import { ShiftDialogs, shiftHours, shiftLabel } from './ShiftDialogs';
import { ShiftForm } from './ShiftForm';

export interface StaffHoursViewProps {
  workShiftsState: RequestState<GetWorkShiftsResponse>;
  onApprove: (shift: WorkShift) => Promise<unknown>;
  onSave: (shift: WorkShiftInput, id?: string) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
}

/** Money → Staff Hours: check typed-in hours and send them to Square. */
export function StaffHoursView({
  workShiftsState,
  onApprove,
  onSave,
  onDelete,
}: StaffHoursViewProps) {
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [editing, setEditing] = useState<WorkShift | null>(null);
  const [deleting, setDeleting] = useState<WorkShift | null>(null);

  /** One at a time, so one refusal does not stop the rest. */
  const approve = async (shifts: WorkShift[]) => {
    setErrors([]);
    for (const shift of shifts) {
      setApprovingId(shift.id);
      try {
        await onApprove(shift);
      } catch (error) {
        const why = errorMessageFor(error, 'Could not approve this shift.');
        setErrors((current) => [...current, `${shiftLabel(shift)}: ${why}`]);
      }
    }
    setApprovingId(null);
  };

  const ready = workShiftsState.status === 'success';
  const shifts = ready ? workShiftsState.data.shifts : [];
  const rateCents = ready ? workShiftsState.data.rateCents : undefined;
  const open = shifts.filter((shift) => shift.status !== 'approved');
  const payable = open.filter((shift) => workShiftRateCents(shift, rateCents) !== undefined);
  /** Kinds waiting for approval that have no rate, when the others do. */
  const unpriced = rateCents
    ? WORK_SHIFT_KINDS.filter((kind) =>
        open.some((shift) => shift.kind === kind && !payable.includes(shift))
      )
    : [];
  const busy = approvingId !== null;

  return (
    <Box sx={{ maxWidth: 860 }}>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{ justifyContent: 'space-between', alignItems: { sm: 'center' }, mb: 1 }}
      >
        <Typography variant="h4" component="h1">
          Staff Hours
        </Typography>
        {ready && (
          <Stack direction="row" spacing={1}>
            <Button onClick={() => setIsAdding(true)} disabled={busy}>
              Add a shift
            </Button>
            {payable.length > 1 && (
              <Button
                variant="contained"
                disabled={busy || !rateCents}
                onClick={() => void approve(payable)}
              >
                {busy
                  ? 'Approving…'
                  : `Approve all ${payable.length} (${formatWorkMinutes(totalWorkShiftMinutes(payable))})`}
              </Button>
            )}
          </Stack>
        )}
      </Stack>
      <Typography color="textSecondary" sx={{ mb: 3 }}>
        Shifts typed in at <Link href="/hours">/hours</Link>. Approving one adds it to Square as a
        timecard, ready for payroll. After that, change it in Square.
      </Typography>

      <Stack spacing={2} sx={{ mb: errors.length > 0 || unpriced.length > 0 || (ready && !rateCents) ? 3 : 0 }}>
        {ready && !rateCents && (
          <Alert severity="warning">
            Set the PIN and pay rates in <Link href="/settings#staff-hours">Settings</Link> before
            approving hours.
          </Alert>
        )}
        {unpriced.map((kind) => (
          <Alert key={kind} severity="warning">
            Set the {WORK_SHIFT_KIND_LABELS[kind]} rate in{' '}
            <Link href="/settings#staff-hours">Settings</Link> before approving those hours.
          </Alert>
        ))}
        {errors.map((error) => (
          <Alert key={error} severity="error">
            {error}
          </Alert>
        ))}
      </Stack>

      {(workShiftsState.status === 'idle' || workShiftsState.status === 'loading') && (
        <Box aria-busy="true" aria-label="Loading hours">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} variant="rounded" height={72} sx={{ mb: 1 }} />
          ))}
        </Box>
      )}
      {workShiftsState.status === 'error' && (
        <Alert severity="error">{workShiftsState.error}</Alert>
      )}
      {ready && shifts.length === 0 && (
        <Typography color="textSecondary">No shifts this pay period or last.</Typography>
      )}

      <Stack spacing={3}>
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
                  <ShiftRow
                    key={shift.id}
                    shift={shift}
                    rateCents={workShiftRateCents(shift, rateCents)}
                    canApprove={!busy && Boolean(rateCents) && payable.includes(shift)}
                    canChange={!busy}
                    isApproving={approvingId === shift.id}
                    onApprove={() => void approve([shift])}
                    onEdit={() => setEditing(shift)}
                    onDelete={() => setDeleting(shift)}
                  />
                ))}
              </Stack>
            </Card>
          </Box>
        ))}
      </Stack>

      <Dialog open={isAdding} onClose={() => setIsAdding(false)} fullWidth maxWidth="xs">
        <DialogTitle>Add a shift</DialogTitle>
        <DialogContent sx={{ pt: '8px !important' }}>
          <ShiftForm
            submitLabel="Save shift"
            onCancel={() => setIsAdding(false)}
            onSubmit={async (shift) => {
              await onSave(shift);
              setIsAdding(false);
            }}
          />
        </DialogContent>
      </Dialog>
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
    </Box>
  );
}

function ShiftRow({
  shift,
  rateCents,
  canApprove,
  canChange,
  isApproving,
  onApprove,
  onEdit,
  onDelete,
}: {
  shift: WorkShift;
  rateCents: number | undefined;
  canApprove: boolean;
  canChange: boolean;
  isApproving: boolean;
  onApprove: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const label = shiftLabel(shift);
  const minutes = workShiftDuration(shift);
  const pay =
    rateCents === undefined
      ? undefined
      : `$${((rateCents * minutes) / 6000).toFixed(2)} at $${(rateCents / 100).toFixed(2)}/h`;
  return (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      spacing={1}
      sx={{ p: 2, alignItems: { sm: 'center' } }}
    >
      <Box sx={{ flexGrow: 1, minWidth: 0 }}>
        <Typography>
          {formatWorkShiftDate(shift.date)} · {WORK_SHIFT_KIND_LABELS[shift.kind]} ·{' '}
          {formatWorkMinutes(minutes)}
        </Typography>
        <Typography variant="body2" color="textSecondary">
          {[shiftHours(shift), pay].filter(Boolean).join(' · ')}
        </Typography>
        {shift.note && (
          <Typography variant="body2" color="textSecondary" sx={{ overflowWrap: 'anywhere' }}>
            {shift.note}
          </Typography>
        )}
        {shift.status === 'approving' && !isApproving && (
          <Typography variant="body2" color="warning">
            Square did not answer. Approve it again to finish.
          </Typography>
        )}
      </Box>
      {shift.status === 'approved' ? (
        <Chip size="small" color="success" variant="outlined" label="In Square" />
      ) : (
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          {shift.status === 'pending' && (
            <>
              <IconButton aria-label={`Change ${label}`} onClick={onEdit} disabled={!canChange}>
                <EditIcon />
              </IconButton>
              <IconButton aria-label={`Delete ${label}`} onClick={onDelete} disabled={!canChange}>
                <DeleteIcon />
              </IconButton>
            </>
          )}
          <Button
            variant="outlined"
            aria-label={`Approve ${label}`}
            onClick={onApprove}
            disabled={!canApprove}
          >
            {isApproving ? 'Approving…' : 'Approve'}
          </Button>
        </Stack>
      )}
    </Stack>
  );
}

'use client';

import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import {
  WORK_SHIFT_KINDS,
  WORK_SHIFT_KIND_LABELS,
  errorMessageFor,
  formatWorkMinutes,
  formatWorkShiftDate,
  studioNow,
  workShiftDuration,
  type WorkShiftInput,
  type WorkShiftKind,
} from '@maple/ts/domain';
import { workShiftValidation } from '@maple/ts/validation';
import { ShiftTimeField } from './ShiftTimeField';

export interface ShiftFormProps {
  /** The shift being changed; left out for a new one. */
  initial?: WorkShiftInput;
  submitLabel: string;
  /** Throws to show why it was refused. */
  onSubmit: (shift: WorkShiftInput) => Promise<unknown>;
  onCancel?: () => void;
}

type Draft = Omit<WorkShiftInput, 'kind' | 'note'> & { kind: WorkShiftKind | null; note: string };

const emptyDraft = (): Draft => ({
  date: studioNow(new Date()).date,
  startTime: '',
  endTime: '',
  kind: 'shop',
  note: '',
});

/** Date, start, end and kind of work. Shared by `/hours` and the admin page. */
export function ShiftForm({ initial, submitLabel, onSubmit, onCancel }: ShiftFormProps) {
  const [draft, setDraft] = useState<Draft>(() =>
    initial
      ? {
          date: initial.date,
          startTime: initial.startTime,
          endTime: initial.endTime,
          kind: initial.kind,
          note: initial.note ?? '',
        }
      : emptyDraft()
  );
  // Today is the usual case, so another day is a button away.
  const [pickingDate, setPickingDate] = useState(draft.date !== studioNow(new Date()).date);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  /** Counts saves, to start the time fields fresh: Enter leaves one focused. */
  const [saves, setSaves] = useState(0);

  const now = studioNow(new Date());
  const result = workShiftValidation(draft, new Date());
  /** Times later today have not happened yet, so they are not offered. */
  const latest = draft.date === now.date ? now.minutes : undefined;
  const minutes = workShiftDuration(draft);
  const errorFor = (field: 'date' | 'startTime' | 'endTime' | 'note'): string | undefined =>
    showErrors ? result.getErrors(field)[0] : undefined;

  const set = (change: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...change }));
    setError(null);
  };

  const submit = async () => {
    setShowErrors(true);
    if (result.hasErrors() || draft.kind === null) return;
    setIsSaving(true);
    setError(null);
    try {
      await onSubmit({ ...draft, kind: draft.kind, note: draft.note.trim() || undefined });
      if (!initial) {
        setDraft(emptyDraft());
        setPickingDate(false);
        setShowErrors(false);
        setSaves((count) => count + 1);
      }
    } catch (e) {
      setError(errorMessageFor(e, 'Could not save. Try again.'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Box
      component="form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Stack spacing={2.5}>
        <ToggleButtonGroup
          exclusive
          fullWidth
          color="primary"
          aria-label="Kind of work"
          value={draft.kind}
          onChange={(_event, kind: WorkShiftKind | null) => kind && set({ kind })}
          sx={{
            '& .MuiToggleButton-root.Mui-selected, & .MuiToggleButton-root.Mui-selected:hover': {
              bgcolor: 'primary.main',
              color: 'primary.contrastText',
            },
          }}
        >
          {WORK_SHIFT_KINDS.map((kind) => (
            <ToggleButton key={kind} value={kind}>
              {WORK_SHIFT_KIND_LABELS[kind]}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        {pickingDate ? (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
            <TextField
              fullWidth
              label="Date"
              type="date"
              autoFocus={!initial}
              value={draft.date}
              onChange={(e) => set({ date: e.target.value })}
              error={Boolean(errorFor('date'))}
              helperText={errorFor('date')}
              slotProps={{ inputLabel: { shrink: true }, htmlInput: { max: now.date } }}
            />
            <Button
              sx={{ height: 56, flexShrink: 0 }}
              onClick={() => {
                setPickingDate(false);
                set({ date: now.date });
              }}
            >
              Today
            </Button>
          </Stack>
        ) : (
          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography>
              Today <Box component="span" sx={{ color: 'text.secondary' }}>({formatWorkShiftDate(draft.date)})</Box>
            </Typography>
            <Button
              size="small"
              onClick={() => {
                setPickingDate(true);
                // Empty, so a day has to be chosen rather than left as today.
                set({ date: '' });
              }}
            >
              Different day
            </Button>
          </Stack>
        )}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: 'flex-start' }}>
          <ShiftTimeField
            key={`start-${saves}`}
            label="Start"
            value={draft.startTime}
            onChange={(startTime) => set({ startTime })}
            latest={latest}
            error={errorFor('startTime')}
          />
          <ShiftTimeField
            key={`end-${saves}`}
            label="End"
            value={draft.endTime}
            onChange={(endTime) => set({ endTime })}
            start={draft.startTime}
            latest={latest}
            error={errorFor('endTime')}
          />
        </Stack>
        <TextField
          label="Note (optional)"
          value={draft.note}
          onChange={(e) => set({ note: e.target.value })}
          error={Boolean(errorFor('note'))}
          helperText={errorFor('note')}
        />
        {error && <Alert severity="error">{error}</Alert>}
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <Button type="submit" variant="contained" size="large" disabled={isSaving}>
            {isSaving ? 'Saving…' : submitLabel}
          </Button>
          {onCancel && (
            <Button onClick={onCancel} disabled={isSaving}>
              Cancel
            </Button>
          )}
          {minutes > 0 && (
            <Typography aria-live="polite" color="textSecondary">
              {formatWorkMinutes(minutes)}
            </Typography>
          )}
        </Stack>
      </Stack>
    </Box>
  );
}

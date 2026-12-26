'use client';

import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  InputAdornment,
  MenuItem,
  Skeleton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  WORK_SHIFT_KINDS,
  WORK_SHIFT_KIND_LABELS,
  WORK_SHIFT_PIN_LENGTH,
  errorMessageFor,
  type RequestState,
  type WorkShiftKind,
} from '@maple/ts/domain';
import type {
  GetWorkShiftSettingsResponse,
  SaveWorkShiftSettingsRequest,
} from '@maple/ts/firebase/api-types';
import { workShiftSettingsValidation } from '@maple/ts/validation';

interface Draft {
  teamMemberId: string;
  rates: Record<WorkShiftKind, string>;
  pin: string;
}

const EMPTY: Draft = {
  teamMemberId: '',
  rates: { shop: '', handyman: '', lessons: '' },
  pin: '',
};

/** Cents as the field shows them; empty for a kind with no rate yet. */
function toDollars(cents: number | undefined): string {
  return cents === undefined ? '' : (cents / 100).toFixed(2);
}

/** Dollars as typed to cents; NaN when it is not a number. */
function toCents(text: string): number {
  return /^\d+(\.\d{0,2})?$/.test(text.trim()) ? Math.round(Number(text) * 100) : Number.NaN;
}

/** Settings → Staff hours: the `/hours` PIN, who the hours are for, and pay. */
export function StaffHoursSettingsCard({
  settingsState,
  onSave,
}: {
  settingsState: RequestState<GetWorkShiftSettingsResponse>;
  onSave: (request: SaveWorkShiftSettingsRequest) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [showErrors, setShowErrors] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<{ severity: 'success' | 'error'; text: string } | null>(
    null
  );

  const loaded = settingsState.status === 'success' ? settingsState.data : undefined;
  useEffect(() => {
    const settings = loaded?.settings;
    if (!settings) return;
    setDraft({
      teamMemberId: settings.teamMemberId,
      rates: {
        shop: toDollars(settings.rateCents.shop),
        handyman: toDollars(settings.rateCents.handyman),
        lessons: toDollars(settings.rateCents.lessons),
      },
      pin: '',
    });
  }, [loaded]);

  const needsPin = loaded !== undefined && !loaded.hasPin;
  const request: SaveWorkShiftSettingsRequest = {
    teamMemberId: draft.teamMemberId,
    rateCents: {
      shop: toCents(draft.rates.shop),
      handyman: toCents(draft.rates.handyman),
      lessons: toCents(draft.rates.lessons),
    },
    ...(draft.pin || needsPin ? { pin: draft.pin } : {}),
  };
  const result = workShiftSettingsValidation(request);
  const errorFor = (field: string): string | undefined =>
    showErrors ? result.getErrors(field)[0] : undefined;

  const change = (next: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...next }));
    setMessage(null);
  };

  const save = async () => {
    setShowErrors(true);
    if (result.hasErrors()) return;
    setIsSaving(true);
    try {
      await onSave(request);
      setShowErrors(false);
      setMessage({ severity: 'success', text: 'Saved.' });
    } catch (error) {
      setMessage({ severity: 'error', text: errorMessageFor(error, 'Could not save') });
    } finally {
      setIsSaving(false);
    }
  };

  // Someone who has left Square's active list still shows as the current pick.
  const members = loaded?.teamMembers ?? [];
  const missing =
    draft.teamMemberId !== '' && !members.some((member) => member.id === draft.teamMemberId);

  return (
    <Card variant="outlined" id="staff-hours">
      <CardContent>
        <Typography variant="h6" component="h2" gutterBottom>
          Staff hours
        </Typography>
        <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
          The PIN opens the hours page at /hours. Approved shifts go to this person in Square, at
          these rates.
        </Typography>

        {(settingsState.status === 'idle' || settingsState.status === 'loading') && (
          <Box aria-busy="true" aria-label="Loading staff hours settings">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} variant="text" height={48} />
            ))}
          </Box>
        )}
        {settingsState.status === 'error' && <Alert severity="error">{settingsState.error}</Alert>}

        {loaded && (
          <Stack spacing={2} sx={{ maxWidth: 480 }}>
            <TextField
              select
              size="small"
              label="Square team member"
              value={draft.teamMemberId}
              onChange={(e) => change({ teamMemberId: e.target.value })}
              error={Boolean(errorFor('teamMemberId'))}
              helperText={errorFor('teamMemberId')}
            >
              {missing && (
                <MenuItem value={draft.teamMemberId}>No longer active in Square</MenuItem>
              )}
              {members.map((member) => (
                <MenuItem key={member.id} value={member.id}>
                  {member.name}
                </MenuItem>
              ))}
            </TextField>
            <Box
              sx={{
                display: 'grid',
                gap: 2,
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' },
              }}
            >
              {WORK_SHIFT_KINDS.map((kind) => (
                <TextField
                  key={kind}
                  fullWidth
                  size="small"
                  label={`${WORK_SHIFT_KIND_LABELS[kind]} rate`}
                  value={draft.rates[kind]}
                  onChange={(e) => change({ rates: { ...draft.rates, [kind]: e.target.value } })}
                  error={Boolean(errorFor(`rateCents.${kind}`))}
                  helperText={errorFor(`rateCents.${kind}`)}
                  slotProps={{
                    input: {
                      startAdornment: <InputAdornment position="start">$</InputAdornment>,
                      endAdornment: <InputAdornment position="end">/h</InputAdornment>,
                    },
                    htmlInput: { inputMode: 'decimal' },
                  }}
                />
              ))}
            </Box>
            <TextField
              size="small"
              label={loaded.hasPin ? 'New PIN' : 'PIN'}
              value={draft.pin}
              onChange={(e) =>
                change({ pin: e.target.value.replace(/\D/g, '').slice(0, WORK_SHIFT_PIN_LENGTH) })
              }
              error={Boolean(errorFor('pin'))}
              helperText={
                errorFor('pin') ??
                (loaded.hasPin
                  ? 'Leave empty to keep the current PIN. It cannot be shown again.'
                  : `${WORK_SHIFT_PIN_LENGTH} digits`)
              }
              slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'off' } }}
            />
            {message && <Alert severity={message.severity}>{message.text}</Alert>}
            <Box>
              <Button variant="contained" onClick={() => void save()} disabled={isSaving}>
                {isSaving ? 'Saving…' : 'Save staff hours settings'}
              </Button>
            </Box>
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}

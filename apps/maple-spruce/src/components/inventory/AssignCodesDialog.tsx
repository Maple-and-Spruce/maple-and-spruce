'use client';

/**
 * AssignCodesDialog (#381): gives register codes to stock already in Square.
 *
 * It asks before it writes: on open it runs a dry run and says how many
 * products would get codes, and which artists still need a register letter.
 * Assigning writes the codes to Square and the portal, then reports what was
 * done and anything Square refused.
 */
import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItem,
  ListItemText,
  Skeleton,
  Typography,
} from '@mui/material';
import type { AssignRegisterCodesResponse } from '@maple/ts/firebase/api-types';
import { errorMessageFor } from '@maple/ts/domain';

type Phase =
  | { status: 'previewing' }
  | { status: 'preview'; preview: AssignRegisterCodesResponse }
  | { status: 'assigning'; preview: AssignRegisterCodesResponse }
  | { status: 'done'; result: AssignRegisterCodesResponse }
  | { status: 'error'; message: string };

export interface AssignCodesDialogProps {
  open: boolean;
  onClose: () => void;
  /** Calls assignRegisterCodes; `dryRun` only counts. */
  onAssign: (dryRun: boolean) => Promise<AssignRegisterCodesResponse>;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function WaitingOnLetters({ response }: { response: AssignRegisterCodesResponse }) {
  if (response.needsLetter.length === 0) return null;
  return (
    <Alert severity="info" sx={{ mt: 2 }}>
      These artists need a register letter first (set it on the artist):
      <List dense disablePadding>
        {response.needsLetter.map((a) => (
          <ListItem key={a.artistId} disableGutters>
            <ListItemText
              primary={`${a.artistName}: ${plural(a.productCount, 'product')}`}
            />
          </ListItem>
        ))}
      </List>
    </Alert>
  );
}

export function AssignCodesDialog({ open, onClose, onAssign }: AssignCodesDialogProps) {
  const [phase, setPhase] = useState<Phase>({ status: 'previewing' });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setPhase({ status: 'previewing' });
    onAssign(true)
      .then((preview) => {
        if (!cancelled) setPhase({ status: 'preview', preview });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setPhase({
            status: 'error',
            message: errorMessageFor(error, 'Could not count the products without codes'),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, onAssign]);

  const handleAssign = async () => {
    if (phase.status !== 'preview') return;
    setPhase({ status: 'assigning', preview: phase.preview });
    try {
      const result = await onAssign(false);
      setPhase({ status: 'done', result });
    } catch (error) {
      setPhase({
        status: 'error',
        message: errorMessageFor(error, 'Could not assign register codes'),
      });
    }
  };

  const busy = phase.status === 'assigning';

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Assign register codes</DialogTitle>
      <DialogContent>
        {phase.status === 'previewing' && (
          <Box aria-busy="true" aria-label="Counting products without codes">
            <Skeleton width="80%" />
            <Skeleton width="60%" />
          </Box>
        )}

        {phase.status === 'error' && <Alert severity="error">{phase.message}</Alert>}

        {(phase.status === 'preview' || phase.status === 'assigning') && (
          <>
            {phase.preview.assigned.length === 0 ? (
              <Typography>Every product in Square already has a register code.</Typography>
            ) : (
              <Typography>
                {plural(phase.preview.assigned.length, 'product')} in Square will get codes (
                {plural(
                  phase.preview.assigned.reduce((n, a) => n + a.variantCount, 0),
                  'code',
                )}
                ). Each code is the artist&apos;s letter and two characters, and becomes the
                item&apos;s SKU in Square, so the register finds it.
              </Typography>
            )}
            <WaitingOnLetters response={phase.preview} />
          </>
        )}

        {phase.status === 'done' && (
          <>
            <Alert severity="success">
              {plural(phase.result.assigned.length, 'product')} now{' '}
              {phase.result.assigned.length === 1 ? 'has' : 'have'} register codes.
            </Alert>
            {phase.result.failed.length > 0 && (
              <Alert severity="error" sx={{ mt: 2 }}>
                Square refused {plural(phase.result.failed.length, 'product')}; their codes
                were not saved:
                <List dense disablePadding>
                  {phase.result.failed.map((f) => (
                    <ListItem key={f.productId} disableGutters>
                      <ListItemText primary={f.name} secondary={f.message} />
                    </ListItem>
                  ))}
                </List>
              </Alert>
            )}
            <WaitingOnLetters response={phase.result} />
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {phase.status === 'done' ? 'Close' : 'Cancel'}
        </Button>
        {(phase.status === 'preview' || phase.status === 'assigning') &&
          phase.preview.assigned.length > 0 && (
            <Button variant="contained" onClick={handleAssign} disabled={busy}>
              {busy ? 'Assigning…' : 'Assign codes'}
            </Button>
          )}
      </DialogActions>
    </Dialog>
  );
}

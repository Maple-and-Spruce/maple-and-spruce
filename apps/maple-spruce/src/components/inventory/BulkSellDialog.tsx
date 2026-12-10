'use client';

/**
 * BulkSellDialog (#382): puts every complete, hand-counted draft in Square.
 *
 * It asks before it writes: on open it runs a dry run and lists the drafts
 * that would go to Square. Drafts with a gap (no artist, no price, a guessed
 * maker) or an estimated count stay put. Making them sellable creates the
 * Square items, then reports what went and anything Square refused.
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
import type { MakeProductsSellableResponse } from '@maple/ts/firebase/api-types';
import { errorMessageFor } from '@maple/ts/domain';

type Phase =
  | { status: 'previewing' }
  | { status: 'preview'; preview: MakeProductsSellableResponse }
  | { status: 'selling'; preview: MakeProductsSellableResponse }
  | { status: 'done'; result: MakeProductsSellableResponse }
  | { status: 'error'; message: string };

export interface BulkSellDialogProps {
  open: boolean;
  onClose: () => void;
  /** Calls makeProductsSellable; `dryRun` only lists. */
  onSell: (dryRun: boolean) => Promise<MakeProductsSellableResponse>;
}

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Shows the first names, so a long list does not push the buttons away. */
function NameList({ names }: { names: string[] }) {
  const shown = names.slice(0, 8);
  return (
    <List dense disablePadding sx={{ mt: 1 }}>
      {shown.map((name, i) => (
        <ListItem key={`${name}-${i}`} disableGutters>
          <ListItemText primary={name} />
        </ListItem>
      ))}
      {names.length > shown.length && (
        <ListItem disableGutters>
          <ListItemText secondary={`and ${names.length - shown.length} more`} />
        </ListItem>
      )}
    </List>
  );
}

export function BulkSellDialog({ open, onClose, onSell }: BulkSellDialogProps) {
  const [phase, setPhase] = useState<Phase>({ status: 'previewing' });

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setPhase({ status: 'previewing' });
    onSell(true)
      .then((preview) => {
        if (!cancelled) setPhase({ status: 'preview', preview });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setPhase({
            status: 'error',
            message: errorMessageFor(error, 'Could not count the drafts ready to sell'),
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, onSell]);

  const handleSell = async () => {
    if (phase.status !== 'preview') return;
    setPhase({ status: 'selling', preview: phase.preview });
    try {
      const result = await onSell(false);
      setPhase({ status: 'done', result });
    } catch (error) {
      setPhase({
        status: 'error',
        // Some of the batch may have gone through before the answer was lost,
        // so say where to look rather than implying nothing happened.
        message: `${errorMessageFor(error, 'Could not make the drafts sellable')}. Some may already be in Square: the inventory list has been reloaded, and opening this again shows what is still waiting.`,
      });
    }
  };

  const busy = phase.status === 'selling';

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Make ready drafts sellable</DialogTitle>
      <DialogContent>
        {phase.status === 'previewing' && (
          <Box aria-busy="true" aria-label="Counting drafts ready to sell">
            <Skeleton width="80%" />
            <Skeleton width="60%" />
          </Box>
        )}

        {phase.status === 'error' && <Alert severity="error">{phase.message}</Alert>}

        {(phase.status === 'preview' || phase.status === 'selling') &&
          (phase.preview.sold.length === 0 ? (
            <Typography>
              No drafts are ready. A draft is ready once it has an artist, a price and a
              quantity, and its count has been checked by hand.
            </Typography>
          ) : (
            <>
              <Typography>
                This will create {plural(phase.preview.sold.length, 'item')} in Square, with
                register codes, ready to ring up. Drafts still missing something, or with an
                estimated count, stay as drafts.
              </Typography>
              <NameList names={phase.preview.sold.map((s) => s.name)} />
            </>
          ))}

        {phase.status === 'done' && (
          <>
            <Alert severity="success">
              {plural(phase.result.sold.length, 'draft')}{' '}
              {phase.result.sold.length === 1 ? 'is' : 'are'} now in Square.
            </Alert>
            {phase.result.failed.length > 0 && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {plural(phase.result.failed.length, 'draft')} could not be made sellable and{' '}
                {phase.result.failed.length === 1 ? 'is' : 'are'} still a draft:
                <List dense disablePadding>
                  {phase.result.failed.map((f) => (
                    <ListItem key={f.productId} disableGutters>
                      <ListItemText primary={f.name} secondary={f.message} />
                    </ListItem>
                  ))}
                </List>
              </Alert>
            )}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {phase.status === 'done' ? 'Close' : 'Cancel'}
        </Button>
        {(phase.status === 'preview' || phase.status === 'selling') &&
          phase.preview.sold.length > 0 && (
            <Button variant="contained" onClick={handleSell} disabled={busy}>
              {busy
                ? 'Creating…'
                : `Make ${plural(phase.preview.sold.length, 'draft')} sellable`}
            </Button>
          )}
      </DialogActions>
    </Dialog>
  );
}

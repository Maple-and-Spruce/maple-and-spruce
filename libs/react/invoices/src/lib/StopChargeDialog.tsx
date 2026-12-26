'use client';

/** Asks before a charge is cancelled, and asks why before one is waived. */
import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  Typography,
} from '@mui/material';
import type { LessonScheduledCharge } from '@maple/ts/domain';
import { formatCents } from '@maple/react/lessons';

export interface StoppingCharge {
  what: 'waive' | 'cancel';
  charge: LessonScheduledCharge;
}

/** What cancelling gives up, and what can still be done about those lessons. */
function describeCancel(
  charge: Pick<LessonScheduledCharge, 'amountCents' | 'lessonIds'>
): string {
  const n = charge.lessonIds.length;
  const [lessons, them] = n === 1 ? ['1 lesson', 'it'] : [`${n} lessons`, 'them'];
  return `${formatCents(charge.amountCents)} for ${lessons} will not be taken, now or automatically later. You can still send an invoice for ${them}.`;
}

/** Mount it only while a charge is being stopped, so each one starts empty. */
export function StopChargeDialog({
  stopping: { what, charge },
  onClose,
  onCancelCharge,
  onWaiveCharge,
}: {
  stopping: StoppingCharge;
  onClose: () => void;
  onCancelCharge: (chargeId: string) => void;
  onWaiveCharge: (chargeId: string, reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  const waiving = what === 'waive';

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        {waiving ? 'Waive this charge' : 'Cancel this charge?'}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="textSecondary">
          {waiving
            ? 'The lessons stay on the books and nothing is charged for them. Say why, so the comped block still makes sense later.'
            : describeCancel(charge)}
        </Typography>
        {waiving && (
          <TextField
            autoFocus
            fullWidth
            label="Reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Makeup for a lesson we cancelled"
            sx={{ mt: 2 }}
          />
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Back</Button>
        <Button
          variant="contained"
          color={waiving ? 'primary' : 'error'}
          disabled={waiving && !reason.trim()}
          onClick={() => {
            if (waiving) onWaiveCharge(charge.id, reason.trim());
            else onCancelCharge(charge.id);
            onClose();
          }}
        >
          {waiving
            ? `Waive ${formatCents(charge.amountCents)}`
            : 'Cancel the charge'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

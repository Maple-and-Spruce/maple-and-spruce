'use client';

import { useState } from 'react';
import { Alert, Dialog, DialogContent, DialogTitle } from '@mui/material';
import { DeleteConfirmDialog } from '@maple/react/ui';
import {
  errorMessageFor,
  formatWorkShiftDate,
  formatWorkShiftTime,
  type StaffWorkShift,
  type WorkShiftInput,
} from '@maple/ts/domain';
import { ShiftForm } from './ShiftForm';

/** `12:00 PM to 4:30 PM`. */
export function shiftHours(shift: WorkShiftInput): string {
  return `${formatWorkShiftTime(shift.startTime)} to ${formatWorkShiftTime(shift.endTime)}`;
}

/** `Sat, Dec 12, 12:00 PM to 4:30 PM`. */
export function shiftLabel(shift: WorkShiftInput): string {
  return `${formatWorkShiftDate(shift.date)}, ${shiftHours(shift)}`;
}

/** Changing and deleting a shift, for both pages. `null` closes a dialog. */
export function ShiftDialogs<T extends StaffWorkShift>({
  editing,
  deleting,
  onClose,
  onSave,
  onDelete,
}: {
  editing: T | null;
  deleting: T | null;
  onClose: () => void;
  onSave: (shift: WorkShiftInput, id: string) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
}) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const close = () => {
    setDeleteError(null);
    onClose();
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(deleting.id);
      close();
    } catch (error) {
      setDeleteError(errorMessageFor(error, 'Could not delete. Try again.'));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <Dialog open={editing !== null} onClose={close} fullWidth maxWidth="xs">
        <DialogTitle>Change shift</DialogTitle>
        <DialogContent sx={{ pt: '8px !important' }}>
          {editing && (
            <ShiftForm
              key={editing.id}
              initial={editing}
              submitLabel="Save changes"
              onCancel={close}
              onSubmit={async (shift) => {
                await onSave(shift, editing.id);
                close();
              }}
            />
          )}
        </DialogContent>
      </Dialog>
      <DeleteConfirmDialog
        open={deleting !== null}
        onClose={close}
        onConfirm={() => void confirmDelete()}
        isDeleting={isDeleting}
        title="Delete shift?"
        itemName={deleting ? shiftLabel(deleting) : ''}
        warningContent={deleteError && <Alert severity="error">{deleteError}</Alert>}
      />
    </>
  );
}

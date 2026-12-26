'use client';

import { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
} from '@mui/material';
import { errorMessageFor, type Room } from '@maple/ts/domain';
import { roomValidation } from '@maple/ts/validation';

interface RoomFormDialogProps {
  open: boolean;
  /** The room being renamed. Leave out to add one. */
  room?: Room;
  onClose: () => void;
  onSubmit: (name: string) => Promise<void>;
}

/** Add or rename a room. */
export function RoomFormDialog({ open, room, onClose, onSubmit }: RoomFormDialogProps) {
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(room?.name ?? '');
    setTouched(false);
    setError(null);
  }, [open, room]);

  const nameError = roomValidation({ name }).getErrors()['name']?.[0];

  const submit = async () => {
    setTouched(true);
    if (nameError || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit(name.trim());
      onClose();
    } catch (e) {
      setError(errorMessageFor(e, 'Failed to save the room'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <DialogTitle>{room ? 'Rename room' : 'Add a room'}</DialogTitle>
        <DialogContent>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          <TextField
            autoFocus
            fullWidth
            required
            label="Room name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={touched && !!nameError}
            helperText={touched ? nameError : undefined}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" disabled={saving}>
            {saving ? 'Saving…' : room ? 'Save' : 'Add room'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

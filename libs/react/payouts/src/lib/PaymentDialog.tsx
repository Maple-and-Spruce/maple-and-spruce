'use client';

import type { ReactNode } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormHelperText,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useSignal, useSignals } from '@maple/react/signals';
import {
  CLASS_INSTRUCTOR_PAYMENT_METHOD_LABELS,
  type ClassInstructorPaymentMethod,
  errorMessageFor,
} from '@maple/ts/domain';
import { todayKey } from './payout-format';

/** What the dialog collects. The method is '' until one is chosen. */
export interface PaymentValues {
  paidOn: string;
  paymentMethod: ClassInstructorPaymentMethod | '';
  paymentReference: string | undefined;
  emailInstructor: boolean;
}

export interface PaymentDialogProps {
  open: boolean;
  title: string;
  /** Who, what for and how much. */
  intro: ReactNode;
  submitLabel: string;
  defaultMethod: ClassInstructorPaymentMethod | '';
  /** Null when the instructor has none; undefined while that isn't known. */
  instructorEmail: string | null | undefined;
  onClose: () => void;
  validate: (values: PaymentValues) => {
    hasErrors: () => boolean;
    getErrors: () => Record<string, string[]>;
  };
  /**
   * Resolve to close the dialog. Resolve with a message to refuse: nothing
   * was recorded, and these numbers can't be submitted again. Reject for a
   * failure worth retrying.
   */
  onSubmit: (values: PaymentValues) => Promise<string | void>;
}

const METHODS = Object.entries(CLASS_INSTRUCTOR_PAYMENT_METHOD_LABELS) as [
  ClassInstructorPaymentMethod,
  string,
][];

/** The form both ways of recording an instructor payment share. */
export function PaymentDialog({
  open,
  title,
  intro,
  submitLabel,
  defaultMethod,
  instructorEmail,
  onClose,
  validate,
  onSubmit,
}: PaymentDialogProps) {
  useSignals();
  const paidOn = useSignal(todayKey());
  const paymentMethod = useSignal<ClassInstructorPaymentMethod | ''>(defaultMethod);
  const paymentReference = useSignal('');
  const wantsEmail = useSignal(true);
  const errors = useSignal<Record<string, string[]>>({});
  const submitError = useSignal('');
  const refusal = useSignal('');
  const submitting = useSignal(false);

  const noEmail = instructorEmail === null;

  const reset = () => {
    paidOn.value = todayKey();
    paymentMethod.value = defaultMethod;
    paymentReference.value = '';
    wantsEmail.value = true;
    errors.value = {};
    submitError.value = '';
    refusal.value = '';
  };

  const close = () => {
    if (submitting.value) return;
    reset();
    onClose();
  };

  const submit = async () => {
    // Synchronous guard: a double click must not record the payment twice.
    if (!open || submitting.value) return;
    const values: PaymentValues = {
      paidOn: paidOn.value,
      paymentMethod: paymentMethod.value,
      paymentReference: paymentReference.value.trim() || undefined,
      emailInstructor: wantsEmail.value && !noEmail,
    };
    const result = validate(values);
    if (result.hasErrors()) {
      errors.value = result.getErrors();
      return;
    }
    errors.value = {};
    submitError.value = '';
    submitting.value = true;
    try {
      const refused = await onSubmit(values);
      submitting.value = false;
      if (refused) {
        refusal.value = refused;
        return;
      }
      reset();
      onClose();
    } catch (e) {
      submitting.value = false;
      submitError.value = errorMessageFor(e, 'Failed to mark paid');
    }
  };

  const fieldError = (field: string) => errors.value[field]?.[0];

  return (
    <Dialog open={open} onClose={close} maxWidth="xs" fullWidth>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
          {intro}
        </Typography>
        {refusal.value && <Alert severity="warning">{refusal.value}</Alert>}
        {submitError.value && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {submitError.value}
          </Alert>
        )}
        {!refusal.value && (
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              label="Paid on"
              type="date"
              value={paidOn.value}
              onChange={(e) => {
                paidOn.value = e.target.value;
              }}
              error={Boolean(fieldError('paidOn'))}
              helperText={fieldError('paidOn')}
              slotProps={{ inputLabel: { shrink: true } }}
              fullWidth
            />
            <FormControl fullWidth error={Boolean(fieldError('paymentMethod'))}>
              <InputLabel id="payment-method-label">Paid with</InputLabel>
              <Select
                labelId="payment-method-label"
                label="Paid with"
                value={paymentMethod.value}
                onChange={(e) => {
                  paymentMethod.value = e.target.value as ClassInstructorPaymentMethod;
                }}
              >
                {METHODS.map(([value, label]) => (
                  <MenuItem key={value} value={value}>
                    {label}
                  </MenuItem>
                ))}
              </Select>
              {fieldError('paymentMethod') && (
                <FormHelperText>{fieldError('paymentMethod')}</FormHelperText>
              )}
            </FormControl>
            <TextField
              label="Reference (optional)"
              value={paymentReference.value}
              onChange={(e) => {
                paymentReference.value = e.target.value;
              }}
              error={Boolean(fieldError('paymentReference'))}
              helperText={
                fieldError('paymentReference') ?? 'A payroll run or bill number, if it helps later'
              }
              fullWidth
            />
            <FormControl>
              <FormControlLabel
                control={
                  <Checkbox
                    checked={wantsEmail.value && !noEmail}
                    onChange={(e) => {
                      wantsEmail.value = e.target.checked;
                    }}
                    disabled={noEmail}
                    slotProps={{ input: { 'aria-describedby': 'email-instructor-help' } }}
                  />
                }
                label="Email them a summary"
              />
              <FormHelperText id="email-instructor-help" sx={{ mt: 0 }}>
                {noEmail
                  ? 'This instructor has no email address. Add one on their profile to send summaries.'
                  : `Classes, seats, share and total. No student names.${
                      instructorEmail ? ` Goes to ${instructorEmail}.` : ''
                    }`}
              </FormHelperText>
            </FormControl>
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={submitting.value}>
          {refusal.value ? 'Close' : 'Cancel'}
        </Button>
        {!refusal.value && (
          <Button variant="contained" onClick={submit} disabled={submitting.value}>
            {submitting.value ? 'Saving…' : submitLabel}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

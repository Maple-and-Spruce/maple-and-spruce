'use client';

import { useCallback, useEffect } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  FormControl,
  FormHelperText,
  InputLabel,
  Select,
  MenuItem,
  Alert,
  InputAdornment,
} from '@mui/material';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import type {
  Discount,
  CreateDiscountInput,
  DiscountType,
  DiscountStatus,
  DiscountAppliesTo,
  DiscountProgram,
  PercentDiscountData,
  AmountDiscountData,
  AmountBeforeDateDiscountData,
} from '@maple/ts/domain';
import { DISCOUNT_TYPES, DISCOUNT_STATUSES, errorMessageFor } from '@maple/ts/domain';
import { discountValidation } from '@maple/ts/validation';
import {
  useSignal,
  useComputed,
  batch,
  useSignals,
} from '@maple/react/signals';

interface DiscountFormProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: CreateDiscountInput) => Promise<void>;
  discount?: Discount;
  isSubmitting?: boolean;
  /**
   * The program every code authored here belongs to. Pinned by the owning
   * page rather than offered as a field: each page manages exactly one
   * program, and `program` is immutable after creation, so a picker could only
   * ever produce a code on the wrong page. Editing an existing discount keeps
   * its stored program.
   */
  program: DiscountProgram;
}

export function DiscountForm({
  open,
  onClose,
  onSubmit,
  discount,
  isSubmitting = false,
  program,
}: DiscountFormProps) {
  useSignals();

  // Form field signals
  const code = useSignal('');
  const type = useSignal<DiscountType>('percent');
  const description = useSignal('');
  const status = useSignal<DiscountStatus>('active');
  const appliesTo = useSignal<DiscountAppliesTo>('order');
  const nthSlot = useSignal<number>(2);
  // null = unlimited; number = max redemptions before code becomes invalid.
  const usageLimit = useSignal<number | null>(null);
  const expiresAt = useSignal<Date | undefined>(undefined);
  const percent = useSignal<number | undefined>(undefined);
  const amountCents = useSignal<number | undefined>(undefined);
  const cutoffDate = useSignal<Date | undefined>(undefined);

  // UI state
  const showValidationErrors = useSignal(false);
  const submitError = useSignal<string | null>(null);

  // Display value for dollar amount input (convert cents to dollars)
  const amountDollars = useComputed(() => {
    if (amountCents.value === undefined) return '';
    return (amountCents.value / 100).toString();
  });

  // Validation
  const validation = useComputed(() => {
    return discountValidation({
      code: code.value,
      type: type.value,
      description: description.value,
      status: status.value,
      program: discount?.program ?? program,
      appliesTo: appliesTo.value,
      nthSlot: nthSlot.value,
      usageLimit: usageLimit.value,
      expiresAt: expiresAt.value,
      percent: percent.value,
      amountCents: amountCents.value,
      cutoffDate: cutoffDate.value,
    });
  });

  const errors = useComputed<Record<string, string[]>>(() => {
    if (!showValidationErrors.value) return {};
    return validation.value.getErrors();
  });

  const getFieldError = useCallback(
    (field: string): string | undefined => {
      const fieldErrors = errors.value[field];
      return fieldErrors?.[0];
    },
    [errors],
  );

  // Initialize form when opening
  useEffect(() => {
    if (!open) return;

    if (discount) {
      batch(() => {
        code.value = discount.code;
        type.value = discount.type;
        description.value = discount.description;
        status.value = discount.status;
        appliesTo.value = discount.appliesTo;
        // Default the form's editable nthSlot to 2 when the saved value is the
        // 'order'-mode placeholder of 1, so toggling to nth-slot-onward shows
        // a sensible starting value.
        nthSlot.value = discount.nthSlot >= 2 ? discount.nthSlot : 2;
        usageLimit.value = discount.usageLimit;
        expiresAt.value = discount.expiresAt
          ? new Date(discount.expiresAt)
          : undefined;
        percent.value =
          discount.type === 'percent' ? discount.percent : undefined;
        amountCents.value =
          discount.type === 'amount' || discount.type === 'amount-before-date'
            ? discount.amountCents
            : undefined;
        cutoffDate.value =
          discount.type === 'amount-before-date'
            ? new Date(discount.cutoffDate)
            : undefined;
        showValidationErrors.value = false;
        submitError.value = null;
      });
    } else {
      batch(() => {
        code.value = '';
        type.value = 'percent';
        description.value = '';
        status.value = 'active';
        appliesTo.value = 'order';
        nthSlot.value = 2;
        usageLimit.value = null;
        expiresAt.value = undefined;
        percent.value = undefined;
        amountCents.value = undefined;
        cutoffDate.value = undefined;
        showValidationErrors.value = false;
        submitError.value = null;
      });
    }
  }, [open, discount]);

  const handleSubmit = useCallback(async () => {
    showValidationErrors.value = true;

    if (!validation.value.isValid()) return;

    submitError.value = null;

    try {
      // Build the discriminated union input
      // Use explicit typed objects to satisfy the discriminated union
      const isNthSlot = appliesTo.value === 'nth-slot-onward';
      const base = {
        code: code.value.toUpperCase(),
        description: description.value,
        status: status.value,
        // An edit keeps the code's stored program (immutable); a create takes
        // the page's.
        program: discount?.program ?? program,
        appliesTo: appliesTo.value,
        // Keep nthSlot=1 for 'order' so the stored doc has a deterministic
        // value (the runtime ignores it for non-nth-slot discounts).
        nthSlot: isNthSlot ? nthSlot.value : 1,
        usageLimit: usageLimit.value,
        usageCount: 0,
        ...(expiresAt.value ? { expiresAt: expiresAt.value } : {}),
      };

      let input: CreateDiscountInput;

      if (type.value === 'percent') {
        const percentInput: Omit<
          PercentDiscountData,
          'id' | 'createdAt' | 'updatedAt'
        > = {
          ...base,
          type: 'percent',
          percent: percent.value!,
        };
        input = percentInput;
      } else if (type.value === 'amount') {
        const amountInput: Omit<
          AmountDiscountData,
          'id' | 'createdAt' | 'updatedAt'
        > = {
          ...base,
          type: 'amount',
          amountCents: amountCents.value!,
        };
        input = amountInput;
      } else {
        const earlyBirdInput: Omit<
          AmountBeforeDateDiscountData,
          'id' | 'createdAt' | 'updatedAt'
        > = {
          ...base,
          type: 'amount-before-date',
          amountCents: amountCents.value!,
          cutoffDate: cutoffDate.value!,
        };
        input = earlyBirdInput;
      }

      await onSubmit(input);
    } catch (error: unknown) {
      submitError.value =
        errorMessageFor(error, 'Failed to save discount');
    }
  }, [
    onSubmit,
    validation,
    type,
    code,
    description,
    status,
    program,
    discount,
    appliesTo,
    nthSlot,
    usageLimit,
    expiresAt,
    percent,
    amountCents,
    cutoffDate,
  ]);

  const handleAmountChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = e.target.value;
      if (value === '') {
        amountCents.value = undefined;
      } else {
        const dollars = parseFloat(value);
        if (!isNaN(dollars)) {
          amountCents.value = Math.round(dollars * 100);
        }
      }
    },
    [amountCents],
  );

  return (
    <LocalizationProvider dateAdapter={AdapterDateFns}>
      <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
        <DialogTitle>
          {discount ? 'Edit Discount' : 'Add Discount Code'}
        </DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
            {submitError.value && (
              <Alert
                severity="error"
                onClose={() => (submitError.value = null)}
              >
                {submitError.value}
              </Alert>
            )}

            <TextField
              label="Discount Code"
              value={code.value}
              onChange={(e) => (code.value = e.target.value.toUpperCase())}
              error={!!getFieldError('code')}
              helperText={
                getFieldError('code') ||
                'Letters, numbers, and hyphens only (e.g., SAVE10, EARLY-BIRD)'
              }
              required
              fullWidth
              slotProps={{
                htmlInput: { style: { fontFamily: 'monospace' } }
              }}
            />

            <TextField
              label="Description"
              value={description.value}
              onChange={(e) => (description.value = e.target.value)}
              error={!!getFieldError('description')}
              helperText={getFieldError('description')}
              required
              fullWidth
              placeholder="e.g., 10% off your registration"
            />

            <FormControl fullWidth required error={!!getFieldError('type')}>
              <InputLabel>Discount Type</InputLabel>
              <Select
                value={type.value}
                label="Discount Type"
                onChange={(e) => {
                  type.value = e.target.value as DiscountType;
                  // Reset type-specific fields
                  if (e.target.value === 'percent') {
                    amountCents.value = undefined;
                    cutoffDate.value = undefined;
                  } else if (e.target.value === 'amount') {
                    percent.value = undefined;
                    cutoffDate.value = undefined;
                  } else {
                    percent.value = undefined;
                  }
                }}
              >
                {DISCOUNT_TYPES.map((t) => (
                  <MenuItem key={t} value={t}>
                    {t === 'percent'
                      ? 'Percentage Off'
                      : t === 'amount'
                        ? 'Fixed Dollar Amount'
                        : 'Early Bird (Amount Before Date)'}
                  </MenuItem>
                ))}
              </Select>
              {getFieldError('type') && (
                <FormHelperText>{getFieldError('type')}</FormHelperText>
              )}
            </FormControl>

            {type.value === 'percent' && (
              <TextField
                label="Percent Off"
                type="number"
                value={percent.value ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  percent.value = val === '' ? undefined : Number(val);
                }}
                error={!!getFieldError('percent')}
                helperText={getFieldError('percent') || '1-100'}
                required
                fullWidth
                slotProps={{
                  input: {
                    endAdornment: (
                      <InputAdornment position="end">%</InputAdornment>
                    ),
                  },

                  htmlInput: { min: 1, max: 100 }
                }} />
            )}

            {(type.value === 'amount' ||
              type.value === 'amount-before-date') && (
              <TextField
                label="Discount Amount"
                type="number"
                value={amountDollars.value}
                onChange={handleAmountChange}
                error={!!getFieldError('amountCents')}
                helperText={getFieldError('amountCents')}
                required
                fullWidth
                slotProps={{
                  input: {
                    startAdornment: (
                      <InputAdornment position="start">$</InputAdornment>
                    ),
                  },

                  htmlInput: { min: 0.01, step: 0.01 }
                }} />
            )}

            {type.value === 'amount-before-date' && (
              <DatePicker
                label="Cutoff Date"
                value={cutoffDate.value ?? null}
                onChange={(newValue) => {
                  cutoffDate.value = newValue ?? undefined;
                }}
                disablePast
                slotProps={{
                  textField: {
                    fullWidth: true,
                    required: true,
                    error: !!getFieldError('cutoffDate'),
                    helperText:
                      getFieldError('cutoffDate') ||
                      'Discount only valid before this date',
                  },
                }}
              />
            )}

            {/* Per-slot pricing is a classes-only concept: Music Together
              prices a family (siblings already get 50% off the 2nd and 3rd),
              so there is only one meaningful choice there and the control is
              hidden rather than shown with a single option. The validation
              suite rejects the combination too, so this is convenience, not
              enforcement. */}
            {program !== 'music-together' && (
              <FormControl
                fullWidth
                required
                error={!!getFieldError('appliesTo')}
              >
                <InputLabel>Applies To</InputLabel>
                <Select
                  value={appliesTo.value}
                  label="Applies To"
                  onChange={(e) => {
                    appliesTo.value = e.target.value as DiscountAppliesTo;
                  }}
                >
                  <MenuItem value="order">Whole order</MenuItem>
                  <MenuItem value="nth-slot-onward">
                    Nth slot onward (pair pricing)
                  </MenuItem>
                </Select>
                <FormHelperText>
                  {getFieldError('appliesTo') ||
                    (appliesTo.value === 'nth-slot-onward'
                      ? 'Discount applies per slot, starting at the slot you choose below.'
                      : 'Discount applies once to the order subtotal.')}
                </FormHelperText>
              </FormControl>
            )}

            {appliesTo.value === 'nth-slot-onward' && (
              <TextField
                label="Discount starts at slot"
                type="number"
                value={nthSlot.value}
                onChange={(e) => {
                  const val = e.target.value;
                  nthSlot.value = val === '' ? 0 : Number(val);
                }}
                error={!!getFieldError('nthSlot')}
                helperText={
                  getFieldError('nthSlot') ||
                  'e.g., 2 = "second slot onward gets the discount"'
                }
                required
                fullWidth
                slotProps={{
                  htmlInput: { min: 2, max: 100, step: 1 }
                }}
              />
            )}

            <TextField
              label="Limit total uses (optional)"
              type="number"
              value={usageLimit.value ?? ''}
              onChange={(e) => {
                const val = e.target.value;
                usageLimit.value = val === '' ? null : Number(val);
              }}
              error={!!getFieldError('usageLimit')}
              helperText={
                getFieldError('usageLimit') ||
                'Leave blank for unlimited uses. Set to 1 for a single-use code.'
              }
              fullWidth
              slotProps={{
                htmlInput: { min: 1, max: 10000, step: 1 }
              }}
            />

            <DatePicker
              label="Expires (optional)"
              value={expiresAt.value ?? null}
              onChange={(newValue) => {
                expiresAt.value = newValue ?? undefined;
              }}
              disablePast
              slotProps={{
                field: { clearable: true },
                textField: {
                  fullWidth: true,
                  error: !!getFieldError('expiresAt'),
                  helperText:
                    getFieldError('expiresAt') ||
                    'Code stops working after this date, regardless of remaining uses.',
                },
              }}
            />

            <FormControl fullWidth required error={!!getFieldError('status')}>
              <InputLabel>Status</InputLabel>
              <Select
                value={status.value}
                label="Status"
                onChange={(e) =>
                  (status.value = e.target.value as DiscountStatus)
                }
              >
                {DISCOUNT_STATUSES.map((s) => (
                  <MenuItem key={s} value={s}>
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </MenuItem>
                ))}
              </Select>
              {getFieldError('status') && (
                <FormHelperText>{getFieldError('status')}</FormHelperText>
              )}
            </FormControl>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            variant="contained"
            disabled={isSubmitting}
          >
            {isSubmitting ? 'Saving...' : discount ? 'Update' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>
    </LocalizationProvider>
  );
}

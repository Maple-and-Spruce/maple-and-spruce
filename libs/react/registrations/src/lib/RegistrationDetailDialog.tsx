'use client';

import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Typography,
  Chip,
  Divider,
  Link,
  Alert,
  FormControlLabel,
  InputAdornment,
  Radio,
  RadioGroup,
  TextField,
} from '@mui/material';
import {
  cancellationReasonLabel,
  formatPrivateHourStart,
  halfRefundCents,
  parseDollarsToCents,
  hasOpenRefundReview,
  isMovedAway,
  moveSourceProblem,
  refundAmountError,
  refundableAmountCents,
  refundedInSquareAmountCents,
  type Registration,
  type RegistrationActivity,
  type RequestState,
  errorMessageFor,
} from '@maple/ts/domain';
import type { RegistrationMoveTarget } from '@maple/ts/firebase/api-types';
import { MoveRegistrationDialog, type MoveChoice } from './MoveRegistrationDialog';
import { RegistrationHistory } from './RegistrationHistory';
import { registrationHref, registrationStatusChip } from './registration-status';

interface RegistrationDetailDialogProps {
  open: boolean;
  onClose: () => void;
  registration: Registration | null;
  className?: string;
  /** Who cancelled or refunded it. */
  historyState: RequestState<RegistrationActivity[]>;
  /**
   * `refundedInSquare`: the money already went back in the Square dashboard,
   * so record the refund without refunding again. `refundCents`: refund
   * only this much (a half or other partial refund); absent for a full one.
   */
  onCancel: (
    id: string,
    refund: boolean,
    refundedInSquare?: boolean,
    refundCents?: number
  ) => Promise<{ registration: Registration; refundId?: string }>;
  /**
   * Save staff's own note. The customer's note is read-only: it stays as
   * they wrote it (#326).
   */
  onUpdateStaffNotes: (id: string, staffNotes: string) => Promise<void>;
  /** A class's name and date, for "Moved to". Undefined when not known (yet). */
  classLabel: (classId: string) => string | undefined;
  /** Where this registration could move; loaded while the picker is open. */
  moveTargetsState: RequestState<RegistrationMoveTarget[]>;
  onMovePickerOpen: (open: boolean) => void;
  /** Move it to another class. `original` is this registration as it now is. */
  onMove: (
    id: string,
    choice: MoveChoice
  ) => Promise<{ original: Registration; emailed: boolean }>;
}

/** Longest staff note; matches the server's validation. */
const STAFF_NOTES_MAX_LENGTH = 2000;

function formatCents(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** What cancelling does about the money. */
type RefundChoice = 'refund' | 'refunded-in-square' | 'none';

/** How much of what is left to give back. */
type RefundAmountChoice = 'full' | 'half' | 'other';

/**
 * The refund amount staff picked, in cents (undefined: everything left), and
 * whether it can be sent. `error` explains an amount typed in that cannot.
 */
function chosenRefundAmount(
  registration: Registration,
  choice: RefundAmountChoice,
  typed: string
): { cents: number | undefined; ready: boolean; error?: string } {
  if (choice === 'full') return { cents: undefined, ready: true };
  if (choice === 'half') {
    return { cents: halfRefundCents(registration), ready: true };
  }
  if (typed.trim() === '') return { cents: undefined, ready: false };
  const cents = parseDollarsToCents(typed);
  const error = Number.isNaN(cents)
    ? 'Enter an amount like 39.75'
    : refundAmountError(cents, refundableAmountCents(registration));
  return { cents, ready: error === undefined, error };
}

/** What the confirm box asks, and what has gone back already. */
function confirmPrompt(
  registration: Registration,
  refundingCancelled: boolean
): string {
  if (!refundingCancelled) {
    return 'Are you sure you want to cancel this registration?';
  }
  const refunded = registration.refundedAmountCents ?? 0;
  if (refunded > 0) {
    return `This registration is cancelled. ${formatCents(refunded)} of ${formatCents(registration.pricePaidCents)} has been refunded.`;
  }
  return 'This registration is cancelled but was not refunded.';
}

/** A flagged Square refund means the money probably already went back. */
function defaultRefundChoice(registration: Registration | null): RefundChoice {
  return registration && hasOpenRefundReview(registration)
    ? 'refunded-in-square'
    : 'refund';
}

function formatDate(date: Date | string): string {
  return new Date(date).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function RegistrationDetailDialog({
  open,
  onClose,
  registration,
  className,
  historyState,
  onCancel,
  onUpdateStaffNotes,
  classLabel,
  moveTargetsState,
  onMovePickerOpen,
  onMove,
}: RegistrationDetailDialogProps) {
  const [isCancelling, setIsCancelling] = useState(false);
  const [refundChoice, setRefundChoice] = useState<RefundChoice>(
    defaultRefundChoice(registration)
  );
  const [amountChoice, setAmountChoice] = useState<RefundAmountChoice>('full');
  const [otherAmount, setOtherAmount] = useState('');
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null);
  const [isPickingMove, setIsPickingMove] = useState(false);
  const [moveSuccess, setMoveSuccess] = useState<string | null>(null);
  const [staffNotesDraft, setStaffNotesDraft] = useState(
    registration?.staffNotes ?? ''
  );
  const [staffNotesSave, setStaffNotesSave] = useState<
    | { status: 'idle' }
    | { status: 'saving' }
    | { status: 'saved' }
    | { status: 'error'; error: string }
  >({ status: 'idle' });

  // A different registration opened in the same dialog starts from its own
  // default, not the last one's choice.
  useEffect(() => {
    setRefundChoice(defaultRefundChoice(registration));
    setAmountChoice('full');
    setOtherAmount('');
    setStaffNotesDraft(registration?.staffNotes ?? '');
    setStaffNotesSave({ status: 'idle' });
    setShowCancelConfirm(false);
    setCancelError(null);
    setCancelSuccess(null);
    setIsPickingMove(false);
    setMoveSuccess(null);
  }, [registration?.id]); // oxlint-disable-line react/exhaustive-deps

  if (!registration) return null;

  const movedAway = isMovedAway(registration);
  const canMove = moveSourceProblem(registration) === undefined;
  const canCancel =
    registration.status === 'confirmed' || registration.status === 'pending';
  const hasPayment = !!registration.squarePaymentId;
  // Cancelled without a refund, and the money is still here to send back.
  const canRefundCancelled =
    registration.status === 'cancelled' &&
    // Moved to another class: the payment is that registration's now.
    !movedAway &&
    hasPayment &&
    refundableAmountCents(registration) > 0;
  const confirmLabels = canRefundCancelled
    ? { idle: 'Confirm Refund', busy: 'Refunding...' }
    : { idle: 'Confirm Cancel', busy: 'Cancelling...' };
  const reviewPending = hasOpenRefundReview(registration);
  const leftCents = refundableAmountCents(registration);

  const issuingRefund = hasPayment && refundChoice === 'refund';
  const amount = issuingRefund
    ? chosenRefundAmount(registration, amountChoice, otherAmount)
    : { cents: undefined, ready: true };
  // Typing in everything that is left is just a full refund.
  const refundCents =
    amount.cents !== undefined && amount.cents < leftCents
      ? amount.cents
      : undefined;

  const savedStaffNotes = registration.staffNotes ?? '';
  const staffNotesChanged = staffNotesDraft.trim() !== savedStaffNotes.trim();
  const staffNotesTooLong = staffNotesDraft.length > STAFF_NOTES_MAX_LENGTH;

  const handleSaveStaffNotes = async () => {
    setStaffNotesSave({ status: 'saving' });
    try {
      await onUpdateStaffNotes(registration.id, staffNotesDraft.trim());
      setStaffNotesSave({ status: 'saved' });
    } catch (error) {
      setStaffNotesSave({
        status: 'error',
        error: errorMessageFor(error, 'Failed to save'),
      });
    }
  };

  const setMovePicker = (picking: boolean): void => {
    setIsPickingMove(picking);
    onMovePickerOpen(picking);
  };

  const handleMove = async (
    choice: MoveChoice,
    target: RegistrationMoveTarget
  ): Promise<void> => {
    const { original, emailed } = await onMove(registration.id, choice);
    // The move added a line to the staff notes. Add it to the box too, or
    // saving the box would wipe it. Unsaved typing is kept.
    const added = (original.staffNotes ?? '').slice(savedStaffNotes.length);
    setStaffNotesDraft((draft) => `${draft}${added}`.trim());
    setMoveSuccess(
      `Moved to ${target.name}.${emailed ? ' The customer was emailed.' : ''}`
    );
    setMovePicker(false);
  };

  const handleCancel = async () => {
    setIsCancelling(true);
    setCancelError(null);

    try {
      const alreadyRefunded = hasPayment && refundChoice === 'refunded-in-square';
      const result = await onCancel(
        registration.id,
        issuingRefund,
        alreadyRefunded,
        ...(refundCents !== undefined ? [refundCents] : [])
      );
      let message = canRefundCancelled
        ? 'Refund recorded'
        : 'Registration cancelled';
      if (result.refundId && refundCents !== undefined) {
        message = canRefundCancelled
          ? `Refund of ${formatCents(refundCents)} issued (${result.refundId})`
          : `Registration cancelled and ${formatCents(refundCents)} refunded (${result.refundId})`;
      } else if (result.refundId) {
        message = canRefundCancelled
          ? `Refund issued (${result.refundId})`
          : `Registration cancelled and refund issued (${result.refundId})`;
      } else if (alreadyRefunded) {
        message = canRefundCancelled
          ? 'Recorded as refunded in Square'
          : 'Registration cancelled and recorded as refunded in Square';
      }
      setCancelSuccess(message);
      setShowCancelConfirm(false);
    } catch (error) {
      setCancelError(
        errorMessageFor(
          error,
          canRefundCancelled ? 'Failed to refund' : 'Failed to cancel'
        )
      );
    } finally {
      setIsCancelling(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Registration Detail</DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          {cancelError && (
            <Alert severity="error" onClose={() => setCancelError(null)}>
              {cancelError}
            </Alert>
          )}
          {cancelSuccess && (
            <Alert severity="success">{cancelSuccess}</Alert>
          )}
          {reviewPending && !cancelSuccess && (
            <Alert severity="warning">
              Square refunded{' '}
              {formatCents(registration.refundReviewAmountCents ?? 0)} on a sale
              that included this class. If it was for this class, cancel it as
              already refunded in Square.
            </Alert>
          )}

          {/* Status + Source */}
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <Typography variant="subtitle2" color="textSecondary">
              Status
            </Typography>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Chip
                label={registration.source === 'pos' ? 'POS' : 'Web'}
                size="small"
                variant="outlined"
                color={registration.source === 'pos' ? 'primary' : 'default'}
              />
              <Chip {...registrationStatusChip(registration)} />
            </Box>
          </Box>
          {registration.movedToRegistrationId && registration.movedToClassId && (
            <Typography variant="body2">
              Moved to{' '}
              <Link
                href={registrationHref(
                  registration.movedToClassId,
                  registration.movedToRegistrationId
                )}
              >
                {classLabel(registration.movedToClassId) ?? 'another class'}
              </Link>
              . The seat and payment are there now.
            </Typography>
          )}
          {registration.movedFromRegistrationId &&
            registration.movedFromClassId && (
              <Typography variant="body2">
                Moved from{' '}
                <Link
                  href={registrationHref(
                    registration.movedFromClassId,
                    registration.movedFromRegistrationId
                  )}
                >
                  {classLabel(registration.movedFromClassId) ?? 'another class'}
                </Link>
              </Typography>
            )}

          <Divider />

          {registration.gift && (
            <Box component="section" aria-label="Gift">
              <Typography variant="subtitle2" color="textSecondary">
                Gift for
              </Typography>
              <Box sx={{ pl: 1 }}>
                <Typography variant="body1" sx={{ fontWeight: 500 }}>
                  {registration.gift.recipientName}
                </Typography>
                <Typography variant="body2" color="textSecondary">
                  {registration.gift.sendTo === 'recipient'
                    ? `We emailed them at ${registration.gift.recipientEmail}`
                    : 'It may be a surprise. We only emailed the buyer.'}
                </Typography>
              </Box>
            </Box>
          )}

          {/* Customer Info */}
          <Typography variant="subtitle2" color="textSecondary">
            {registration.gift ? 'Bought by' : 'Customer'}
          </Typography>
          <Box sx={{ pl: 1 }}>
            <Typography variant="body1" sx={{
              fontWeight: 500
            }}>
              {registration.customerName}
            </Typography>
            <Typography variant="body2" color="textSecondary">
              {registration.customerEmail}
            </Typography>
            {registration.customerPhone && (
              <Typography variant="body2" color="textSecondary">
                {registration.customerPhone}
              </Typography>
            )}
            {registration.marketingOptIn && (
              <Typography variant="body2" color="textSecondary">
                Asked to join the mailing list
              </Typography>
            )}
            {(registration.textReminderOptIn ||
              registration.textReviewOptIn) && (
              <Typography variant="body2" color="textSecondary">
                Asked for texts:{' '}
                {[
                  registration.textReminderOptIn && 'reminders',
                  registration.textReviewOptIn && 'a review request',
                ]
                  .filter(Boolean)
                  .join(' and ')}
              </Typography>
            )}
          </Box>

          <Divider />

          {/* Class Info */}
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <Typography variant="subtitle2" color="textSecondary">
              Class
            </Typography>
            <Typography variant="body2">
              {className || registration.classId}
            </Typography>
          </Box>

          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <Typography variant="subtitle2" color="textSecondary">
              {registration.slotStart ? 'Hour' : 'Quantity'}
            </Typography>
            <Typography variant="body2">
              {registration.slotStart
                ? formatPrivateHourStart(registration.slotStart)
                : `${registration.quantity} spot${registration.quantity > 1 ? 's' : ''}`}
            </Typography>
          </Box>

          {registration.slotStart && (
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Typography variant="subtitle2" color="textSecondary">
                Group
              </Typography>
              <Typography variant="body2">
                {registration.groupSize
                  ? `about ${registration.groupSize} people`
                  : 'size not given'}
              </Typography>
            </Box>
          )}

          <Divider />

          {/* Payment Info */}
          <Typography variant="subtitle2" color="textSecondary">
            Payment
          </Typography>
          <Box sx={{ pl: 1 }}>
            <Typography variant="body2">
              Amount: {formatCents(registration.pricePaidCents)}
            </Typography>
            {registration.discountCode && (
              <Typography variant="body2">
                Discount: {registration.discountCode} (-
                {formatCents(registration.discountAmountCents ?? 0)})
              </Typography>
            )}
            {registration.squarePaymentId && (
              <Typography variant="caption" color="textSecondary">
                Square: {registration.squarePaymentId}
              </Typography>
            )}
          </Box>

          {/* The customer's note, as they wrote it */}
          {registration.notes?.trim() && (
            <>
              <Divider />
              <Typography variant="subtitle2" color="textSecondary">
                Customer note
              </Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
                {registration.notes}
              </Typography>
            </>
          )}

          {/* Staff's own notes */}
          <Divider />
          <TextField
            label="Staff notes"
            placeholder="Only staff see this"
            multiline
            minRows={2}
            size="small"
            fullWidth
            // Always above the box: it has a placeholder, and a multiline
            // field's label otherwise sat on top of typed text.
            slotProps={{ inputLabel: { shrink: true } }}
            value={staffNotesDraft}
            onChange={(e) => {
              setStaffNotesDraft(e.target.value);
              setStaffNotesSave({ status: 'idle' });
            }}
            error={staffNotesTooLong}
            helperText={
              staffNotesTooLong
                ? `Keep it to ${STAFF_NOTES_MAX_LENGTH} characters`
                : undefined
            }
          />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Button
              size="small"
              variant="outlined"
              onClick={handleSaveStaffNotes}
              disabled={
                !staffNotesChanged ||
                staffNotesTooLong ||
                staffNotesSave.status === 'saving'
              }
            >
              {staffNotesSave.status === 'saving' ? 'Saving…' : 'Save staff notes'}
            </Button>
            {staffNotesSave.status === 'saved' && !staffNotesChanged && (
              <Typography variant="caption" color="success">
                Saved
              </Typography>
            )}
          </Box>
          {staffNotesSave.status === 'error' && (
            <Alert severity="error">{staffNotesSave.error}</Alert>
          )}

          <Divider />

          {/* Timestamps */}
          <Box
            sx={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <Typography variant="subtitle2" color="textSecondary">
              Registered
            </Typography>
            <Typography variant="caption">
              {formatDate(registration.createdAt)}
            </Typography>
          </Box>

          {/* History */}
          <Typography variant="subtitle2" color="textSecondary">
            History
          </Typography>
          {registration.cancellationReason && (
            <Typography variant="body2">
              Customer&apos;s reason:{' '}
              {cancellationReasonLabel(registration.cancellationReason)}
            </Typography>
          )}
          <RegistrationHistory
            historyState={historyState}
            status={registration.status}
          />

          {/* Move to another class. The result shows where the button was. */}
          {moveSuccess && <Alert severity="success">{moveSuccess}</Alert>}
          {canMove && !cancelSuccess && !showCancelConfirm && (
            <>
              <Divider />
              <Button variant="outlined" onClick={() => setMovePicker(true)}>
                Move to another class
              </Button>
            </>
          )}

          {/* Cancel Section, or refund one already cancelled */}
          {(canCancel || canRefundCancelled) && !cancelSuccess && (
            <>
              <Divider />
              {!showCancelConfirm ? (
                <Button
                  color="error"
                  variant="outlined"
                  onClick={() => setShowCancelConfirm(true)}
                >
                  {canRefundCancelled ? 'Refund' : 'Cancel Registration'}
                </Button>
              ) : (
                <Box
                  sx={{
                    p: 2,
                    border: 1,
                    borderColor: 'error.main',
                    borderRadius: 1,
                  }}
                >
                  <Typography variant="body2" gutterBottom>
                    {confirmPrompt(registration, canRefundCancelled)}
                  </Typography>
                  {hasPayment && (
                    <RadioGroup
                      aria-label="Refund"
                      value={refundChoice}
                      onChange={(e) =>
                        setRefundChoice(e.target.value as RefundChoice)
                      }
                    >
                      <FormControlLabel
                        value="refund"
                        control={<Radio size="small" />}
                        label="Issue a refund"
                      />
                      {refundChoice === 'refund' && (
                        <Box sx={{ pl: 4 }}>
                          <RadioGroup
                            aria-label="Refund amount"
                            value={amountChoice}
                            onChange={(e) =>
                              setAmountChoice(
                                e.target.value as RefundAmountChoice
                              )
                            }
                          >
                            <FormControlLabel
                              value="full"
                              control={<Radio size="small" />}
                              label={`Full: ${formatCents(leftCents)}`}
                            />
                            <FormControlLabel
                              value="half"
                              control={<Radio size="small" />}
                              label={`Half: ${formatCents(halfRefundCents(registration))}`}
                            />
                            <FormControlLabel
                              value="other"
                              control={<Radio size="small" />}
                              label="Other amount"
                            />
                          </RadioGroup>
                          {amountChoice === 'other' && (
                            <TextField
                              label="Refund amount"
                              size="small"
                              value={otherAmount}
                              onChange={(e) => setOtherAmount(e.target.value)}
                              error={amount.error !== undefined}
                              helperText={
                                amount.error ??
                                `Up to ${formatCents(leftCents)}`
                              }
                              sx={{ mt: 1, maxWidth: 200 }}
                              slotProps={{
                                input: {
                                  startAdornment: (
                                    <InputAdornment position="start">
                                      $
                                    </InputAdornment>
                                  ),
                                },
                                htmlInput: { inputMode: 'decimal' },
                              }}
                            />
                          )}
                        </Box>
                      )}
                      <FormControlLabel
                        value="refunded-in-square"
                        control={<Radio size="small" />}
                        label={`Already refunded in Square (don't refund again): record ${formatCents(refundedInSquareAmountCents(registration))}`}
                      />
                      {canCancel && (
                        <FormControlLabel
                          value="none"
                          control={<Radio size="small" />}
                          label="Cancel without a refund"
                        />
                      )}
                    </RadioGroup>
                  )}
                  <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
                    <Button
                      color="error"
                      variant="contained"
                      onClick={handleCancel}
                      disabled={isCancelling || !amount.ready}
                      size="small"
                    >
                      {isCancelling ? confirmLabels.busy : confirmLabels.idle}
                    </Button>
                    <Button
                      onClick={() => setShowCancelConfirm(false)}
                      disabled={isCancelling}
                      size="small"
                    >
                      Back
                    </Button>
                  </Box>
                </Box>
              )}
            </>
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
      {isPickingMove && (
        <MoveRegistrationDialog
          registration={registration}
          fromLabel={
            classLabel(registration.classId) ?? className ?? 'its class'
          }
          targetsState={moveTargetsState}
          onMove={handleMove}
          onClose={() => setMovePicker(false)}
        />
      )}
    </Dialog>
  );
}

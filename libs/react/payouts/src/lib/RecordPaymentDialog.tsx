'use client';

import type {
  ClassInstructorPayoutPreview,
  RecordClassInstructorPaymentRequest,
  RecordClassInstructorPaymentResponse,
} from '@maple/ts/firebase/api-types';
import { recordClassInstructorPaymentValidation } from '@maple/ts/validation';
import { PaymentDialog, type PaymentValues } from './PaymentDialog';
import { formatMoney, formatStatementPeriod } from './payout-format';

/** The amount being recorded, as it stood when "I paid" was pressed. */
export interface PaymentToRecord {
  preview: ClassInstructorPayoutPreview;
  /** One per opened dialog, so sending it twice records one payment. */
  requestId: string;
}

export interface RecordPaymentDialogProps {
  /** The dialog is open while this is set. */
  payment: PaymentToRecord | null;
  onClose: () => void;
  onSubmit: (
    input: RecordClassInstructorPaymentRequest
  ) => Promise<RecordClassInstructorPaymentResponse>;
}

/**
 * "I paid this": makes the statement and marks it paid in one step. If the
 * amount has changed since the page showed it, nothing is recorded.
 */
export function RecordPaymentDialog({ payment, onClose, onSubmit }: RecordPaymentDialogProps) {
  const preview = payment?.preview;
  const shown = preview?.totalOwedCents ?? 0;
  const toInput = (values: PaymentValues) => ({
    requestId: payment?.requestId ?? '',
    instructorId: preview?.instructorId ?? '',
    expectedTotalCents: shown,
    ...values,
  });
  return (
    <PaymentDialog
      open={payment !== null}
      title="Record a payment"
      intro={
        preview && (
          <>
            {preview.instructorName}, classes held {formatStatementPeriod(preview)}:{' '}
            <strong>{formatMoney(shown)}</strong>. Pay it in Square first; this makes the statement
            and marks it paid.
          </>
        )
      }
      submitLabel="Record payment"
      defaultMethod="payroll"
      instructorEmail={preview?.instructorEmail}
      onClose={onClose}
      validate={(values) => recordClassInstructorPaymentValidation(toInput(values))}
      onSubmit={async (values) => {
        const result = await onSubmit(toInput(values) as RecordClassInstructorPaymentRequest);
        if (result.outcome === 'recorded') return undefined;
        return `Nothing was recorded. The amount owed changed from ${formatMoney(shown)} to ${formatMoney(
          result.totalOwedCents
        )} after this page loaded. Close this and check the new amount.`;
      }}
    />
  );
}

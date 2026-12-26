'use client';

import type { ClassInstructorStatement } from '@maple/ts/domain';
import type { MarkClassInstructorStatementPaidRequest } from '@maple/ts/firebase/api-types';
import { markClassInstructorStatementPaidValidation } from '@maple/ts/validation';
import { PaymentDialog, type PaymentValues } from './PaymentDialog';
import { formatMoney, formatStatementPeriod } from './payout-format';

export interface MarkStatementPaidDialogProps {
  /** The statement being paid; the dialog is open while this is set. */
  statement: ClassInstructorStatement | null;
  /** Null when the instructor has none; undefined while that isn't known. */
  instructorEmail: string | null | undefined;
  onClose: () => void;
  onSubmit: (input: MarkClassInstructorStatementPaidRequest) => Promise<void>;
}

/**
 * Record that David paid a statement outside the app: the day, how
 * (Square Payroll, Bill Pay, other) and an optional reference.
 */
export function MarkStatementPaidDialog({
  statement,
  instructorEmail,
  onClose,
  onSubmit,
}: MarkStatementPaidDialogProps) {
  const toInput = (values: PaymentValues) => ({ id: statement?.id ?? '', ...values });
  return (
    <PaymentDialog
      open={statement !== null}
      title="Mark statement paid"
      intro={
        statement && (
          <>
            {statement.instructorName}, classes held {formatStatementPeriod(statement)}:{' '}
            <strong>{formatMoney(statement.totalOwedCents)}</strong>. Pay it in Square first; this
            only records that you did. Use the day you paid, even if that was a while ago.
          </>
        )
      }
      submitLabel="Mark paid"
      defaultMethod=""
      instructorEmail={instructorEmail}
      onClose={onClose}
      validate={(values) => markClassInstructorStatementPaidValidation(toInput(values))}
      onSubmit={(values) =>
        onSubmit(toInput(values) as MarkClassInstructorStatementPaidRequest)
      }
    />
  );
}

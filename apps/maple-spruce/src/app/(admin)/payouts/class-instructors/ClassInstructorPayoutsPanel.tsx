'use client';

import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material';
import {
  ClassInstructorPayoutPreview,
  ClassInstructorStatementsList,
  InstructorYearTotals,
  MarkStatementPaidDialog,
  RecordPaymentDialog,
  ThroughDatePicker,
  formatMoney,
  formatStatementPeriod,
  recordedPaymentNotice,
  type PaymentNotice,
  type PaymentToRecord,
} from '@maple/react/payouts';
import { useClassInstructorPayouts } from '@maple/react/data';
import { errorMessageFor, type ClassInstructorStatement } from '@maple/ts/domain';

export const statementHref = (id: string): string => `/payouts/instructor-statements/${id}`;

/**
 * Class instructors tab on /payouts: what each instructor is owed and not yet
 * paid, every statement, and what was paid each year. Nothing here moves
 * money — David pays in Square and records it.
 */
export function ClassInstructorPayoutsPanel() {
  // Empty means "everything that has finished"; a day leaves later classes
  // for another statement (recording a payment made a while ago).
  const [throughDate, setThroughDate] = useState('');
  const {
    previewState,
    statementsState,
    generateStatement,
    markStatementPaid,
    recordPayment,
    voidStatement,
  } = useClassInstructorPayouts({ throughDate: throughDate || undefined });
  const [recording, setRecording] = useState<PaymentToRecord | null>(null);
  const [notice, setNotice] = useState<PaymentNotice | null>(null);
  const [paying, setPaying] = useState<ClassInstructorStatement | null>(null);
  const [voiding, setVoiding] = useState<ClassInstructorStatement | null>(null);
  const [voidBusy, setVoidBusy] = useState(false);
  const [voidError, setVoidError] = useState<string | null>(null);

  // Undefined until the previews have loaded: not known yet, rather than none.
  const payingEmail =
    paying && previewState.status === 'success'
      ? previewState.data.previews.find((p) => p.instructorId === paying.instructorId)
          ?.instructorEmail
      : undefined;

  const askToVoid = (statement: ClassInstructorStatement | null) => {
    setVoidError(null);
    setVoiding(statement);
  };

  const confirmVoid = async () => {
    if (!voiding || voidBusy) return;
    setVoidBusy(true);
    setVoidError(null);
    try {
      await voidStatement(voiding.id);
      setVoiding(null);
    } catch (err) {
      setVoidError(errorMessageFor(err, 'Could not void the statement'));
    } finally {
      setVoidBusy(false);
    }
  };

  return (
    <>
      <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
        Contract instructors get their pay rate of what students paid for each class, after
        discounts and before sales tax. Pay whenever you like: after each class, weekly or monthly.
        Pay it in Square Payroll, then press &quot;I paid&quot; to record it. To send a statement
        before you pay, generate it first and mark it paid later.
      </Typography>

      <Box sx={{ mb: 2 }}>
        <ThroughDatePicker value={throughDate} onChange={setThroughDate} />
      </Box>

      {notice && (
        <Alert severity={notice.severity} onClose={() => setNotice(null)} sx={{ mb: 2 }}>
          {notice.text}
        </Alert>
      )}

      <ClassInstructorPayoutPreview
        previewState={previewState}
        onRecordPayment={(preview) => {
          setNotice(null);
          setRecording({ preview, requestId: crypto.randomUUID() });
        }}
        onGenerate={async (instructorId) => {
          await generateStatement(instructorId);
        }}
        onMarkPaid={(statementId) => {
          if (statementsState.status !== 'success') return;
          setPaying(statementsState.data.statements.find((s) => s.id === statementId) ?? null);
        }}
        statementHref={statementHref}
      />

      <Typography variant="h5" component="h2" sx={{ mt: 5, mb: 2 }}>
        Statements
      </Typography>
      <ClassInstructorStatementsList
        statementsState={statementsState}
        onMarkPaid={setPaying}
        onVoid={askToVoid}
        statementHref={statementHref}
      />

      <Typography variant="h5" component="h2" sx={{ mt: 5, mb: 1 }}>
        Paid by year
      </Typography>
      <Typography variant="body2" color="textSecondary" sx={{ mb: 2 }}>
        What was actually paid, by the day you paid it. Use these for the 1099-NEC and the
        workers&apos; comp audit.
      </Typography>
      <InstructorYearTotals statementsState={statementsState} />

      <MarkStatementPaidDialog
        statement={paying}
        instructorEmail={payingEmail}
        onClose={() => setPaying(null)}
        onSubmit={async (input) => {
          setNotice(null);
          setNotice(recordedPaymentNotice(await markStatementPaid(input)));
        }}
      />

      <RecordPaymentDialog
        payment={recording}
        onClose={() => setRecording(null)}
        onSubmit={async (input) => {
          const result = await recordPayment({ ...input, ...(throughDate && { throughDate }) });
          if (result.outcome === 'recorded') setNotice(recordedPaymentNotice(result.email));
          return result;
        }}
      />

      <Dialog open={voiding !== null} onClose={() => !voidBusy && setVoiding(null)}>
        <DialogTitle>Void this statement?</DialogTitle>
        <DialogContent>
          {voidError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {voidError}
            </Alert>
          )}
          {voiding && (
            <DialogContentText>
              {voiding.instructorName}, classes held {formatStatementPeriod(voiding)} ({formatMoney(voiding.totalOwedCents)}).
              Its sessions go back to unpaid, so you can generate it again.
            </DialogContentText>
          )}
        </DialogContent>
        <DialogActions>
          <Stack direction="row" spacing={1}>
            <Button onClick={() => setVoiding(null)} disabled={voidBusy}>
              Keep it
            </Button>
            <Button color="error" variant="contained" onClick={confirmVoid} disabled={voidBusy}>
              {voidBusy ? 'Voiding…' : 'Void statement'}
            </Button>
          </Stack>
        </DialogActions>
      </Dialog>
    </>
  );
}

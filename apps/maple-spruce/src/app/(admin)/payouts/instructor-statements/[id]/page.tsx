'use client';

import { use, useState } from 'react';
import { Alert, Box, Button, GlobalStyles, Stack } from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import Link from 'next/link';
import {
  ClassInstructorStatementView,
  MarkStatementPaidDialog,
  recordedPaymentNotice,
  type PaymentNotice,
} from '@maple/react/payouts';
import { useClassInstructorStatement } from '@maple/react/data';

/**
 * One class-instructor statement, ready to print or save as a PDF to send
 * to the instructor. Print hides the admin chrome and the action buttons.
 */
export default function InstructorStatementPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { statementState, markStatementPaid } = useClassInstructorStatement(id);
  const [paying, setPaying] = useState(false);
  const [notice, setNotice] = useState<PaymentNotice | null>(null);
  const loaded = statementState.status === 'success' ? statementState.data : null;
  const statement = loaded?.statement ?? null;

  return (
    <>
      <GlobalStyles
        styles={{
          '@media print': {
            'nav, .MuiDrawer-root, .MuiAppBar-root, [data-print-hide]': {
              display: 'none !important',
            },
            body: { background: '#fff' },
          },
        }}
      />
      <Stack direction="row" spacing={1} sx={{ mb: 3 }} data-print-hide>
        <Button component={Link} href="/payouts?tab=classes" startIcon={<ArrowBackIcon />}>
          Payouts
        </Button>
        <Box sx={{ flex: 1 }} />
        {statement?.status === 'pending' && (
          <Button variant="outlined" onClick={() => setPaying(true)}>
            Mark paid
          </Button>
        )}
        <Button
          variant="contained"
          startIcon={<PrintIcon />}
          onClick={() => window.print()}
          disabled={!statement}
        >
          Print / Save PDF
        </Button>
      </Stack>

      {notice && (
        <Alert
          severity={notice.severity}
          onClose={() => setNotice(null)}
          sx={{ mb: 2, maxWidth: 880 }}
          data-print-hide
        >
          {notice.text}
        </Alert>
      )}

      <Box sx={{ maxWidth: 880 }}>
        <ClassInstructorStatementView statementState={statementState} />
      </Box>

      <MarkStatementPaidDialog
        statement={paying ? statement : null}
        instructorEmail={loaded?.instructorEmail}
        onClose={() => setPaying(false)}
        onSubmit={async (input) => setNotice(recordedPaymentNotice(await markStatementPaid(input)))}
      />
    </>
  );
}

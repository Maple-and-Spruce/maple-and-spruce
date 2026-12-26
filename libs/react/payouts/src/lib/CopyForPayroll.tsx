'use client';

import { useEffect, useState } from 'react';
import { Button, Stack, Typography } from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';

export interface CopyForPayrollProps {
  amountCents: number;
  memo: string;
}

type Copied = 'amount' | 'memo';

/** Copy the amount and a short memo, to paste into Square Payroll. */
export function CopyForPayroll({ amountCents, memo }: CopyForPayrollProps) {
  const [copied, setCopied] = useState<Copied | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async (what: Copied, text: string) => {
    setFailed(false);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      setFailed(true);
    }
  };

  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', my: 1 }}>
      <Button
        size="small"
        startIcon={<ContentCopyIcon />}
        // Digits only: an amount box won't take "$1,234.50".
        onClick={() => copy('amount', (amountCents / 100).toFixed(2))}
      >
        {copied === 'amount' ? 'Copied!' : 'Copy amount'}
      </Button>
      <Button size="small" startIcon={<ContentCopyIcon />} onClick={() => copy('memo', memo)}>
        {copied === 'memo' ? 'Copied!' : 'Copy memo'}
      </Button>
      <Typography variant="body2" color="textSecondary">
        {memo}
      </Typography>
      {failed && (
        <Typography variant="body2" color="error" role="alert">
          Could not copy. Try again.
        </Typography>
      )}
    </Stack>
  );
}

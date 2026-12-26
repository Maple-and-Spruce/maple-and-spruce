'use client';

import { useEffect, useState } from 'react';
import { Button, Stack, Typography } from '@mui/material';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import type { CraftClubMember, RequestState } from '@maple/ts/domain';

interface Props {
  /** Every member, not the filtered table: the button always copies all active ones. */
  allMembersState: RequestState<CraftClubMember[]>;
}

/** Copies the email of every member whose status is Active, ready to paste into Bcc. */
export function CopyActiveEmailsButton({ allMembersState }: Props) {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);

  useEffect(() => {
    if (result !== 'copied') return;
    const timer = setTimeout(() => setResult(null), 2000);
    return () => clearTimeout(timer);
  }, [result]);

  const emails =
    allMembersState.status === 'success'
      ? allMembersState.data
          .filter((member) => member.status === 'active')
          .map((member) => member.email)
      : null;

  const handleCopy = async () => {
    if (!emails) return;
    try {
      await navigator.clipboard.writeText(emails.join(', '));
      setResult('copied');
    } catch {
      setResult('failed');
    }
  };

  let problem: string | null = null;
  if (allMembersState.status === 'error') {
    problem = 'Could not load the active members.';
  } else if (result === 'failed') {
    problem = 'Could not copy the emails. Try again.';
  }

  const count = emails ? ` (${emails.length})` : '';

  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
      <Button
        variant="outlined"
        startIcon={<ContentCopyIcon />}
        onClick={handleCopy}
        disabled={!emails?.length}
      >
        {result === 'copied' ? 'Copied!' : `Copy active emails${count}`}
      </Button>
      {problem && (
        <Typography variant="body2" color="error" role="alert">
          {problem}
        </Typography>
      )}
    </Stack>
  );
}

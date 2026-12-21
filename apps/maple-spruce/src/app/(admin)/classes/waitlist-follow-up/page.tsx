'use client';

import { Button, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useRoles } from '@maple/react/auth';
import { WaitlistFollowUpList } from '../../../../components/waitlist-follow-up';
import { useWaitlistFollowUps } from '../../../../hooks';

export default function WaitlistFollowUpPage() {
  const { isAdmin } = useRoles();
  const { followUpsState, sendFollowUp } = useWaitlistFollowUps();

  return (
    <>
      <Button
        startIcon={<ArrowBackIcon />}
        href="/classes"
        sx={{ mb: 2 }}
        size="small"
      >
        Back to Classes
      </Button>
      <Typography variant="h4" component="h1" gutterBottom>
        Waitlist follow-up
      </Typography>
      <Typography color="textSecondary" sx={{ mb: 3, maxWidth: 680 }}>
        People who joined a waitlist, and similar classes with open spots.
        Nothing is sent until you send it, and each signup gets one email.
      </Typography>
      <WaitlistFollowUpList
        followUpsState={followUpsState}
        canSend={isAdmin}
        onSend={sendFollowUp}
      />
    </>
  );
}

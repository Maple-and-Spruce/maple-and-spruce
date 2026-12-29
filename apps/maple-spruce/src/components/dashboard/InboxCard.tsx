'use client';

import type { ReactNode } from 'react';
import NextLink from 'next/link';
import { Alert, Box, Link, Typography } from '@mui/material';
import { borders, colors, text } from '@maple/react/theme';
import type { InboxItem, RequestState } from '@maple/ts/domain';
import { DashboardCard, DashboardCardError, DashboardCardSkeleton } from './DashboardCard';
import { InboxGroupRow, InboxRow } from './InboxRow';
import { INBOX_PATH, INBOX_ROW_CAP, groupInboxItems } from './inbox-view';

export interface InboxCardProps {
  inboxState: RequestState<InboxItem[]>;
  now: Date;
  /** Mark an item done. The hook removes it at once and records it for everyone. */
  onDismiss: (key: string) => void;
  /** Set when a "Mark done" could not be recorded and the row came back. */
  dismissError?: string | null;
  onClearDismissError?: () => void;
}

/** Nothing to do: shared with the inbox page. */
export function AllCaughtUp() {
  return (
    <Box
      sx={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        px: 2.5,
        borderTop: `1px solid ${borders.subtle}`,
      }}
    >
      <Typography sx={{ fontSize: 18, color: text.primary }}>
        All caught up
      </Typography>
      <Typography color="textSecondary" sx={{ fontSize: 14, mt: 0.5 }}>
        New inquiries, failed charges and unsigned agreements land here.
      </Typography>
    </Box>
  );
}

/**
 * The Home dashboard's Inbox (#235): the studio's to-dos, most urgent first,
 * one row per kind so ten of the same thing cannot push out everything else.
 * Each row links to where it is resolved; every item is on the inbox page.
 */
export function InboxCard({
  inboxState,
  now,
  onDismiss,
  dismissError,
  onClearDismissError,
}: InboxCardProps) {
  let body;
  let aside: string | undefined;
  let footer: ReactNode;

  if (inboxState.status === 'error') {
    body = (
      <DashboardCardError message={`Couldn't load the inbox: ${inboxState.error}`} />
    );
  } else if (inboxState.status !== 'success') {
    body = <DashboardCardSkeleton rows={4} />;
  } else {
    const items = inboxState.data;
    const groups = groupInboxItems(items).slice(0, INBOX_ROW_CAP);
    aside = `${items.length} to do`;
    footer = (
      <Link
        component={NextLink}
        href={INBOX_PATH}
        underline="hover"
        sx={{ fontWeight: 600, color: colors.sageGreenDark }}
      >
        {items.length > 0 ? `See all ${items.length}` : 'Open the inbox'}
      </Link>
    );
    body = (
      <>
        {dismissError && (
          <Box sx={{ px: 2.5, pb: 1 }}>
            <Alert severity="error" onClose={onClearDismissError}>
              {dismissError}
            </Alert>
          </Box>
        )}
        {items.length === 0 ? (
          <AllCaughtUp />
        ) : (
          <Box
            component="ul"
            aria-label="Inbox items"
            sx={{ listStyle: 'none', m: 0, p: 0 }}
          >
            {groups.map((group) =>
              group.items.length === 1 ? (
                <InboxRow
                  key={group.kind}
                  item={group.items[0]}
                  now={now}
                  onDismiss={onDismiss}
                />
              ) : (
                <InboxGroupRow key={group.kind} group={group} now={now} />
              )
            )}
          </Box>
        )}
      </>
    );
  }

  return (
    <DashboardCard title="Inbox" aside={aside} footer={footer}>
      {body}
    </DashboardCard>
  );
}

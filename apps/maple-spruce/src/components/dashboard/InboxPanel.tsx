'use client';

import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Skeleton,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { borders, colors, radii, surfaces, text } from '@maple/react/theme';
import { INBOX_AUTO_CLEAR_DAYS } from '@maple/ts/domain';
import type { InboxDoneItem, InboxItem, RequestState } from '@maple/ts/domain';
import { AllCaughtUp } from './InboxCard';
import { InboxRow } from './InboxRow';
import { groupInboxItems, inboxDoneText, inboxGroupTitle } from './inbox-view';

export interface InboxPanelProps {
  inboxState: RequestState<InboxItem[]>;
  doneState: RequestState<InboxDoneItem[]>;
  now: Date;
  onDismiss: (key: string) => void;
  onRestore: (key: string) => void;
  /** Set when a "Mark done" or "Put back" could not be recorded. */
  actionError?: string | null;
  onClearActionError?: () => void;
}

const listCard = {
  listStyle: 'none',
  m: 0,
  p: 0,
  bgcolor: surfaces.paper,
  borderRadius: `${radii.lg}px`,
  border: `1px solid ${borders.subtle}`,
  overflow: 'hidden',
  '& > li:first-of-type': { borderTop: 'none' },
} as const;

function ToDo({
  items,
  now,
  onDismiss,
}: {
  items: InboxItem[];
  now: Date;
  onDismiss: (key: string) => void;
}) {
  if (items.length === 0) {
    return (
      <Box sx={{ ...listCard, py: 6 }}>
        <AllCaughtUp />
      </Box>
    );
  }
  const groups = groupInboxItems(items);
  const singles = groups.filter((g) => g.items.length === 1);
  return (
    <>
      {singles.length > 0 && (
        <Box component="ul" aria-label="One of a kind" sx={listCard}>
          {singles.map((g) => (
            <InboxRow key={g.kind} item={g.items[0]} now={now} onDismiss={onDismiss} wrap />
          ))}
        </Box>
      )}
      {groups
        .filter((g) => g.items.length > 1)
        .map((g) => (
          <Box component="section" key={g.kind} aria-label={inboxGroupTitle(g)} sx={listCard}>
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 2,
                pl: 2.5,
                pr: 1.25,
                py: 1,
              }}
            >
              <Typography component="h2" sx={{ fontSize: 18, color: text.primary }}>
                {inboxGroupTitle(g)}
              </Typography>
              <Button size="small" onClick={() => g.items.forEach((i) => onDismiss(i.key))}>
                Mark all done
              </Button>
            </Box>
            <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
              {g.items.map((i) => (
                <InboxRow key={i.key} item={i} now={now} onDismiss={onDismiss} wrap />
              ))}
            </Box>
          </Box>
        ))}
    </>
  );
}

function Done({
  done,
  now,
  onRestore,
}: {
  done: InboxDoneItem[];
  now: Date;
  onRestore: (key: string) => void;
}) {
  if (done.length === 0) {
    return (
      <Typography color="textSecondary" sx={{ py: 6, textAlign: 'center' }}>
        Nothing marked done lately
      </Typography>
    );
  }
  return (
    <Box component="ul" aria-label="Done items" sx={listCard}>
      {done.map((d) => (
        <Box
          component="li"
          key={d.item.key}
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 2,
            pl: 2.5,
            pr: 1.25,
            py: 1.25,
            borderTop: `1px solid ${borders.subtle}`,
          }}
        >
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: 16, color: colors.brownDark }}>
              {d.item.title}
            </Typography>
            {d.item.detail && (
              <Typography color="textSecondary" sx={{ fontSize: 13 }}>
                {d.item.detail}
              </Typography>
            )}
            <Typography color="textSecondary" sx={{ fontSize: 13 }}>
              {inboxDoneText(d, now)}
            </Typography>
          </Box>
          <Button
            size="small"
            aria-label={`Put back: ${d.item.title}`}
            onClick={() => onRestore(d.item.key)}
            sx={{ flexShrink: 0 }}
          >
            Put back
          </Button>
        </Box>
      ))}
    </Box>
  );
}

/** The inbox page: every item by kind, and what was marked done or cleared itself. */
export function InboxPanel({
  inboxState,
  doneState,
  now,
  onDismiss,
  onRestore,
  actionError,
  onClearActionError,
}: InboxPanelProps) {
  const [tab, setTab] = useState<'todo' | 'done'>('todo');
  const failed = inboxState.status === 'error' ? inboxState.error : null;

  let body;
  if (failed !== null) {
    body = <Alert severity="error">Couldn&apos;t load the inbox: {failed}</Alert>;
  } else if (inboxState.status !== 'success' || doneState.status !== 'success') {
    body = (
      <Box aria-busy="true" aria-label="Loading">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} variant="rounded" height={64} sx={{ mb: 1.5 }} />
        ))}
      </Box>
    );
  } else if (tab === 'todo') {
    body = <ToDo items={inboxState.data} now={now} onDismiss={onDismiss} />;
  } else {
    body = <Done done={doneState.data} now={now} onRestore={onRestore} />;
  }

  return (
    <Box sx={{ maxWidth: 860, mx: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1.5,
        }}
      >
        <Typography component="h1" sx={{ fontSize: 32, lineHeight: 1.2, color: text.primary }}>
          Inbox
        </Typography>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={tab}
          onChange={(_, next: 'todo' | 'done' | null) => next && setTab(next)}
          aria-label="Show"
        >
          <ToggleButton value="todo">
            To do{inboxState.status === 'success' ? ` ${inboxState.data.length}` : ''}
          </ToggleButton>
          <ToggleButton value="done">Done</ToggleButton>
        </ToggleButtonGroup>
      </Box>
      {actionError && (
        <Alert severity="error" onClose={onClearActionError}>
          {actionError}
        </Alert>
      )}
      {body}
      <Typography sx={{ fontSize: 14, color: text.primary }}>
        Most items clear themselves after {INBOX_AUTO_CLEAR_DAYS} days. Unpaid money and refund
        requests stay until they are settled.
      </Typography>
    </Box>
  );
}

'use client';

import { useState } from 'react';
import { useInbox } from '@maple/react/data';
import { InboxPanel } from '../../../components/dashboard';

/** Every inbox item on one page. Admin only: no nav item names other roles for it. */
export default function InboxPage() {
  const { inboxState, doneState, dismiss, restore, dismissError, clearDismissError } =
    useInbox();
  // Ages are in days and hours, so the time the page opened is close enough.
  const [now] = useState(() => new Date());
  return (
    <InboxPanel
      inboxState={inboxState}
      doneState={doneState}
      now={now}
      onDismiss={dismiss}
      onRestore={restore}
      actionError={dismissError}
      onClearActionError={clearDismissError}
    />
  );
}

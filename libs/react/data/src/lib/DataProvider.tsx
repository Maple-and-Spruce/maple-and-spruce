'use client';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { onAuthStateChanged } from 'firebase/auth';
import { getMapleAuth } from '@maple/ts/firebase/firebase-config';
import { createQueryClient } from './query-client';

/**
 * Shares one query cache across the signed-in admin app.
 *
 * The cache belongs to a user. Signing out empties it, and a different user
 * gets a new one with every screen remounted, so nobody sees data loaded with
 * someone else's permissions. Mount it inside the auth guard.
 */
export function DataProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState(() => ({
    uid: getMapleAuth().currentUser?.uid,
    client: createQueryClient(),
  }));

  useEffect(
    () =>
      onAuthStateChanged(getMapleAuth(), (user) => {
        if (!user) {
          // No remount here: the auth guard is about to unmount these screens,
          // and remounting them first would send requests with no user.
          session.client.clear();
        } else if (user.uid !== session.uid) {
          session.client.clear();
          setSession({ uid: user.uid, client: createQueryClient() });
        }
      }),
    [session]
  );

  return (
    <QueryClientProvider client={session.client}>
      <Fragment key={session.uid}>{children}</Fragment>
    </QueryClientProvider>
  );
}

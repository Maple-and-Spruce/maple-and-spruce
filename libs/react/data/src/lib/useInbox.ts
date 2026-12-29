'use client';

import { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RequestStateUtil, type InboxDoneItem, type InboxItem } from '@maple/ts/domain';
import { createClient, lessonsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { INBOX_KEY } from './lesson-keys';
import { useRequestState } from './use-request-state';

const api = createClient(lessonsApi, callRoute);

interface InboxData {
  items: InboxItem[];
  done: InboxDoneItem[];
}

/**
 * The studio-wide inbox: the card on the admin Home dashboard (#235) and the
 * inbox page.
 *
 * Admin-only server-side, so mount it with `enabled` false for anyone else.
 *
 * `dismiss` is optimistic: the row leaves at once, and the call that records
 * it for everyone runs behind. If that call fails the row is put back where
 * it was and `dismissError` says so — a row that silently came back on the
 * next load would look like the click did nothing.
 */
export function useInbox(enabled = true) {
  const queryClient = useQueryClient();
  const [dismissError, setDismissError] = useState<string | null>(null);
  // Hidden rather than taken out of the list, so one that fails returns to its
  // place, and a refresh already on its way cannot bring back a hidden one.
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());

  const query = useQuery({
    queryKey: INBOX_KEY,
    queryFn: async (): Promise<InboxData> => {
      // `done` is missing until the functions deploy catches up with this page.
      const { items, done } = await api.getInbox({});
      return { items, done: done ?? [] };
    },
    enabled,
    staleTime: 0,
  });
  const dataState = useRequestState(query, 'Failed to fetch');

  const unhide = useCallback(
    (key: string) => setHidden((keys) => new Set([...keys].filter((k) => k !== key))),
    []
  );

  const dismiss = useCallback(
    async (key: string) => {
      setDismissError(null);
      setHidden((keys) => new Set(keys).add(key));
      try {
        await api.dismissInboxItem({ key });
        queryClient.setQueryData<InboxData>(INBOX_KEY, (data) => {
          const item = data?.items.find((i) => i.key === key);
          if (!data || !item) return data;
          return {
            items: data.items.filter((i) => i.key !== key),
            done: [
              { item, reason: 'marked-done', at: new Date().toISOString() },
              ...data.done,
            ],
          };
        });
      } catch (error) {
        console.error('Failed to mark an inbox item done:', error);
        unhide(key);
        setDismissError("Couldn't mark that done. It's back in the list; try again.");
      }
    },
    [queryClient, unhide]
  );

  /** Undo "Mark done", or bring back an item that cleared itself. */
  const restore = useCallback(
    async (key: string) => {
      setDismissError(null);
      try {
        await api.restoreInboxItem({ key });
        unhide(key);
        // The server knows where it belongs in the order.
        await queryClient.invalidateQueries({ queryKey: INBOX_KEY });
      } catch (error) {
        console.error('Failed to put an inbox item back:', error);
        setDismissError("Couldn't put that back. Try again.");
      }
    },
    [queryClient, unhide]
  );

  return {
    inboxState: useMemo(
      () =>
        RequestStateUtil.map(dataState, (data) =>
          data.items.filter((i) => !hidden.has(i.key))
        ),
      [dataState, hidden]
    ),
    doneState: useMemo(
      () => RequestStateUtil.map(dataState, (data) => data.done),
      [dataState]
    ),
    dismiss,
    restore,
    dismissError,
    clearDismissError: useCallback(() => setDismissError(null), []),
  };
}

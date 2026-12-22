'use client';

import { useCallback, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RequestStateUtil, type InboxItem } from '@maple/ts/domain';
import type {
  DismissInboxItemRequest,
  DismissInboxItemResponse,
  GetInboxRequest,
  GetInboxResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { INBOX_KEY } from './lesson-keys';
import { useRequestState } from './use-request-state';

/**
 * The studio-wide inbox on the admin Home dashboard (#235).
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
    queryFn: async () =>
      (await callRoute<GetInboxRequest, GetInboxResponse>('lessons', 'getInbox', {})).items,
    enabled,
    staleTime: 0,
  });
  const itemsState = useRequestState(query, 'Failed to fetch');

  const dismiss = useCallback(
    async (key: string) => {
      setDismissError(null);
      setHidden((keys) => new Set(keys).add(key));
      try {
        await callRoute<DismissInboxItemRequest, DismissInboxItemResponse>(
          'lessons', 'dismissInboxItem', { key }
        );
        queryClient.setQueryData<InboxItem[]>(INBOX_KEY, (items) =>
          items?.filter((i) => i.key !== key)
        );
      } catch (error) {
        console.error('Failed to mark an inbox item done:', error);
        setHidden((keys) => new Set([...keys].filter((k) => k !== key)));
        setDismissError("Couldn't mark that done. It's back in the list; try again.");
      }
    },
    [queryClient]
  );

  return {
    inboxState: useMemo(
      () =>
        RequestStateUtil.map(itemsState, (items) => items.filter((i) => !hidden.has(i.key))),
      [itemsState, hidden]
    ),
    dismiss,
    dismissError,
    clearDismissError: useCallback(() => setDismissError(null), []),
  };
}

/**
 * Restore Inbox Item
 *
 * "Put back" on the inbox page: undoes "Mark done" for everyone, or brings
 * back an item that cleared itself. The router validates the key the same way
 * as for a dismissal.
 */
import { InboxDismissalRepository } from '@maple/firebase/database';
import { inboxKindOfKey, type InboxItemKind } from '@maple/ts/domain';
import type {
  RestoreInboxItemRequest,
  RestoreInboxItemResponse,
} from '@maple/ts/firebase/api-types';

export async function restoreInboxItem(
  data: RestoreInboxItemRequest
): Promise<RestoreInboxItemResponse> {
  await InboxDismissalRepository.restore({
    key: data.key,
    // Validated as a known kind before the handler runs.
    kind: inboxKindOfKey(data.key) as InboxItemKind,
  });
  return { key: data.key };
}

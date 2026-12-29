/**
 * Home inbox API types (#235): the studio-wide to-do list on the admin Home
 * dashboard, and "Mark done". Both are admin-only routes on the lessons router.
 */
import type { InboxDoneItem, InboxItem } from '@maple/ts/domain';

export type GetInboxRequest = Record<string, never>;

export interface GetInboxResponse {
  /** Most urgent first, dismissed items already removed. */
  items: InboxItem[];
  /** Marked done or cleared by itself, newest first. */
  done: InboxDoneItem[];
}

export interface DismissInboxItemRequest {
  /** The item's `key`, exactly as `getInbox` returned it. */
  key: string;
}

export interface DismissInboxItemResponse {
  key: string;
}

/** Put an item back in the inbox. */
export type RestoreInboxItemRequest = DismissInboxItemRequest;
export type RestoreInboxItemResponse = DismissInboxItemResponse;

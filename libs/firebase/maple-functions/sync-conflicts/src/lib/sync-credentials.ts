import {
  SQUARE_SECRET_NAMES,
  SQUARE_STRING_NAMES,
} from '@maple/firebase/square';

/** Conflicts are compared with, and settled in, both Square and Etsy. */
export const SYNC_SECRET_NAMES = [
  ...SQUARE_SECRET_NAMES,
  'ETSY_API_KEY',
  'ETSY_SHARED_SECRET',
] as const;
export const SYNC_STRING_NAMES = [
  ...SQUARE_STRING_NAMES,
  'ETSY_REDIRECT_URI',
] as const;

export type SyncSecrets = Record<(typeof SYNC_SECRET_NAMES)[number], string>;
export type SyncStrings = Record<(typeof SYNC_STRING_NAMES)[number], string>;

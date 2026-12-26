import { FirestoreTokenStorage } from '@maple/firebase/database';
import { EtsyClient } from '@maple/firebase/etsy';

export const ETSY_SECRET_NAMES = ['ETSY_API_KEY', 'ETSY_SHARED_SECRET'] as const;
export const ETSY_STRING_NAMES = ['ETSY_REDIRECT_URI'] as const;

export type EtsySecrets = Record<(typeof ETSY_SECRET_NAMES)[number], string>;
export type EtsyStrings = Record<(typeof ETSY_STRING_NAMES)[number], string>;

/** Build an Etsy client from the function's secrets and strings. */
export function createEtsyClient(
  secrets: EtsySecrets,
  strings: EtsyStrings
): EtsyClient {
  return new EtsyClient({
    apiKey: secrets.ETSY_API_KEY,
    sharedSecret: secrets.ETSY_SHARED_SECRET,
    tokenStorage: FirestoreTokenStorage,
    redirectUri: strings.ETSY_REDIRECT_URI,
  });
}

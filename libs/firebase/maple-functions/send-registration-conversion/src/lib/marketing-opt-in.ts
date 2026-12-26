/**
 * Add a buyer who ticked "Email me new classes" to MailerLite (#38).
 *
 * Unlike the purchase beacons this also covers free registrations: consent
 * does not depend on the price. It never brings back someone who has
 * unsubscribed, and it never throws, so MailerLite being down cannot affect a
 * registration. The choice stays on the registration (`marketingOptIn`).
 */
import { isE2ETestEmail } from '@maple/firebase/functions';
import {
  MailerLiteError,
  subscribe,
  type MailerLiteConnection,
} from '@maple/firebase/mailerlite';

export interface MarketingOptInData {
  customerEmail?: string;
  status?: string;
  marketingOptIn?: boolean;
  movedFromRegistrationId?: string | null;
}

/** True once, when a registration with the box ticked becomes confirmed. */
export function shouldSubscribe(
  before: MarketingOptInData | undefined,
  after: MarketingOptInData | undefined,
): boolean {
  if (!after || after.marketingOptIn !== true) return false;
  if (after.status !== 'confirmed' || before?.status === 'confirmed') {
    return false;
  }
  // Moved from another class: the original already signed them up, and they
  // may have unsubscribed since.
  if (after.movedFromRegistrationId) return false;
  return Boolean(after.customerEmail) && !isE2ETestEmail(after.customerEmail ?? '');
}

/** Returns whether MailerLite accepted the sign-up. */
export async function subscribeIfOptedIn(
  before: MarketingOptInData | undefined,
  after: MarketingOptInData | undefined,
  groupId: string,
  mailerLite: MailerLiteConnection,
): Promise<boolean> {
  if (!groupId.trim() || !shouldSubscribe(before, after)) return false;
  try {
    await subscribe(mailerLite, {
      email: after?.customerEmail as string,
      groupId: groupId.trim(),
      resubscribe: false,
    });
    return true;
  } catch (err) {
    const status = err instanceof MailerLiteError ? err.status : undefined;
    if (status === 422) {
      console.log('[marketingOptIn] MailerLite refused: unsubscribed or invalid');
    } else {
      // Never the address, only what MailerLite answered.
      console.error('[marketingOptIn] MailerLite sign-up failed', {
        status,
        error: status ? undefined : String(err),
      });
    }
    return false;
  }
}

/**
 * Add a buyer who ticked "Add me to your mailing list" to MailerLite (#38).
 *
 * Unlike the purchase beacons this also covers free registrations: consent
 * does not depend on the price. It never brings back someone who has
 * unsubscribed, and it never throws.
 *
 * The answer is saved as `marketingOptInResult`. When MailerLite is down
 * nothing is saved, and the daily `sendClassReminders` job tries again
 * (`retry-opt-ins.ts`).
 */
import { RegistrationRepository } from '@maple/firebase/database';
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

/**
 * Sign one buyer up and save MailerLite's answer. Safe to repeat: MailerLite
 * leaves an existing subscriber as they are. `failed` saves nothing, so it is
 * tried again later.
 */
export async function syncMarketingOptIn(
  registrationId: string,
  email: string,
  groupId: string,
  mailerLite: MailerLiteConnection,
): Promise<'added' | 'refused' | 'failed'> {
  try {
    let result: 'added' | 'refused' = 'added';
    try {
      await subscribe(mailerLite, { email, groupId, resubscribe: false });
    } catch (err) {
      if (!(err instanceof MailerLiteError && err.status === 422)) throw err;
      result = 'refused';
    }
    await RegistrationRepository.setMarketingOptInResult(registrationId, result);
    return result;
  } catch (err) {
    // Never the address, only what MailerLite answered.
    const status = err instanceof MailerLiteError ? err.status : undefined;
    console.error('[marketingOptIn] Sign-up failed; the daily job will retry', {
      registrationId,
      status,
      error: status ? undefined : String(err),
    });
    return 'failed';
  }
}

/** The trigger's half: sign up on the write that confirms a registration. */
export async function subscribeIfOptedIn(
  registrationId: string,
  before: MarketingOptInData | undefined,
  after: MarketingOptInData | undefined,
  groupId: string,
  mailerLite: MailerLiteConnection,
): Promise<void> {
  if (!groupId.trim() || !shouldSubscribe(before, after)) return;
  await syncMarketingOptIn(
    registrationId,
    after?.customerEmail as string,
    groupId.trim(),
    mailerLite,
  );
}

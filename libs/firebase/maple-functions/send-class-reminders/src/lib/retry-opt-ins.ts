/**
 * Try again for buyers who ticked "Add me to your mailing list" but whose sign-up
 * never reached MailerLite (it was down when their registration was
 * confirmed). Part of the daily `sendClassReminders` job.
 */
import { defineSecret, defineString } from 'firebase-functions/params';
import { RegistrationRepository } from '@maple/firebase/database';
import { isE2ETestEmail } from '@maple/firebase/functions';
import { syncMarketingOptIn } from '@maple/firebase/maple-functions/send-registration-conversion';

/** Bound to the schedule here, and to `triggerClassReminders` by name. */
export const mailerLiteApiKey = defineSecret('MAILERLITE_API_KEY');
const mailerLiteBaseUrl = defineString('MAILERLITE_BASE_URL', {
  default: 'https://connect.mailerlite.com',
});
// Empty (as in dev) turns this off; see send-registration-conversion.
const attendeesGroupId = defineString('MAILERLITE_ATTENDEES_GROUP_ID', {
  default: '',
});

const RETRY_DAYS = 30;

/** Each failure can take 5 seconds, so stop when MailerLite is plainly down. */
const MAX_FAILURES = 3;

export interface RetryOptInsResult {
  added: number;
  refused: number;
  failed: number;
}

export const EMPTY_RETRY_RESULT: RetryOptInsResult = {
  added: 0,
  refused: 0,
  failed: 0,
};

export async function retryMissedOptIns(now: Date): Promise<RetryOptInsResult> {
  const result = { ...EMPTY_RETRY_RESULT };
  const groupId = attendeesGroupId.value().trim();
  if (!groupId) return result;

  const since = new Date(now.getTime() - RETRY_DAYS * 24 * 60 * 60 * 1000);
  const missed = (await RegistrationRepository.findCreatedSince(since)).filter(
    (r) =>
      r.marketingOptIn === true &&
      !r.marketingOptInResult &&
      r.status === 'confirmed' &&
      !!r.customerEmail &&
      !isE2ETestEmail(r.customerEmail)
  );
  for (const registration of missed) {
    const outcome = await syncMarketingOptIn(
      registration.id,
      registration.customerEmail,
      groupId,
      { baseUrl: mailerLiteBaseUrl.value(), apiKey: mailerLiteApiKey.value() }
    );
    result[outcome] += 1;
    if (result.failed >= MAX_FAILURES) break;
  }
  return result;
}

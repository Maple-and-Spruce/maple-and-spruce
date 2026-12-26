/**
 * The follow-ups, minus anyone who has left the MailerLite newsletter,
 * bounced there, or reported it as spam. Unsubscribing from the studio's
 * marketing covers this email too.
 *
 * A match is copied to our own opt-outs. That is what takes the person off
 * the Home inbox's count, which is built without calling MailerLite.
 */
import { EmailOptOutRepository } from '@maple/firebase/database';
import { throwFailedPrecondition } from '@maple/firebase/functions';
import {
  findUnmailableEmails,
  type MailerLiteConnection,
} from '@maple/firebase/mailerlite';
import { normalizeEmail, type WaitlistFollowUp } from '@maple/ts/domain';
import { loadWaitlistFollowUps } from './load-waitlist-follow-ups';

export async function loadMailableFollowUps(
  mailerLite: MailerLiteConnection,
  /** Whether to refuse when MailerLite cannot be asked. Sending must. */
  { requireMailerLite }: { requireMailerLite: boolean },
  now: Date = new Date()
): Promise<WaitlistFollowUp[]> {
  const followUps = await loadWaitlistFollowUps(now);
  if (followUps.length === 0) return followUps;

  let unmailable: Set<string>;
  try {
    unmailable = await findUnmailableEmails(mailerLite);
  } catch (error) {
    console.error('[classWaitlist] MailerLite unsubscribes not checked', error);
    if (!requireMailerLite) return followUps;
    throwFailedPrecondition(
      'We could not check who has unsubscribed in MailerLite, so nothing was sent. Try again in a few minutes.'
    );
  }

  const left = [
    ...new Set(
      followUps
        .flatMap((f) => f.people.map((p) => normalizeEmail(p.email)))
        .filter((email) => unmailable.has(email))
    ),
  ];
  if (left.length === 0) return followUps;
  await EmailOptOutRepository.optOut(left, 'mailerlite');
  return loadWaitlistFollowUps(now);
}

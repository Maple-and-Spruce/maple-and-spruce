/**
 * Send the waitlist follow-up for one category to the people Katie left
 * ticked.
 *
 * The list is rebuilt here rather than trusted from the page: someone may
 * have booked, opted out or been emailed since it loaded, and a class may
 * have filled. Only people still on the rebuilt list are emailed, so the
 * route can never send to an address that is not on a waitlist.
 *
 * Each person's signups are claimed before their email is queued. Pressing
 * Send twice, or two people sending at once, emails each person once.
 */
import {
  ClassWaitlistRepository,
  EmailOptOutRepository,
  getDb,
} from '@maple/firebase/database';
import {
  queueMail,
  throwFailedPrecondition,
  throwInvalidArgument,
} from '@maple/firebase/functions';
import type { MailerLiteConnection } from '@maple/firebase/mailerlite';
import { normalizeEmail, waitlistFollowUpEmail } from '@maple/ts/domain';
import type {
  SendWaitlistFollowUpRequest,
  SendWaitlistFollowUpResponse,
} from '@maple/ts/firebase/api-types';
import { loadMailableFollowUps } from './load-mailable-follow-ups';

/** The admin app page behind the email's opt-out link. Public: no sign-in. */
export const EMAIL_OPT_OUT_PATH = '/email-opt-out';

const TEMPLATE = 'waitlist-follow-up';

export async function sendWaitlistFollowUp(
  data: SendWaitlistFollowUpRequest,
  portalUrl: string | undefined,
  mailerLite: MailerLiteConnection,
  now: Date = new Date()
): Promise<SendWaitlistFollowUpResponse> {
  if (!data?.categoryId) throwInvalidArgument('Category is required');
  if (
    !Array.isArray(data.emails) ||
    data.emails.length === 0 ||
    !data.emails.every((e) => typeof e === 'string')
  ) {
    throwInvalidArgument('Choose at least one person to email');
  }
  // No portal address, no working opt-out link, so nothing may go out.
  if (!portalUrl) throw new Error('ADMIN_PORTAL_URL is not set');

  // Templates are loaded by hand (tools/seed-email-templates.ts). Mail queued
  // without one fails later, unseen, after everyone was marked as emailed.
  const template = await getDb().collection('email-templates').doc(TEMPLATE).get();
  if (!template.exists) {
    throwFailedPrecondition(
      'The email template has not been set up yet, so nothing was sent.'
    );
  }

  const wanted = new Set(data.emails.map(normalizeEmail));
  const followUps = await loadMailableFollowUps(
    mailerLite,
    { requireMailerLite: true },
    now
  );
  const followUp = followUps.find((f) => f.categoryId === data.categoryId);
  const people = (followUp?.people ?? []).filter((p) =>
    wanted.has(normalizeEmail(p.email))
  );

  let sent = 0;
  let failed = 0;
  for (const person of people) {
    if (!(await ClassWaitlistRepository.claimFollowUp(person.signups, now))) {
      continue;
    }
    try {
      const token = await EmailOptOutRepository.createLinkToken(person.email);
      const queued = await queueMail({
        to: person.email,
        templateName: TEMPLATE,
        sender: 'maple-spruce',
        data: {
          ...waitlistFollowUpEmail(followUp?.categoryName ?? '', person),
          // In the fragment, so it never reaches a server log.
          optOutUrl: `${portalUrl}${EMAIL_OPT_OUT_PATH}#${token}`,
        },
      });
      if (queued) sent += 1;
    } catch (error) {
      failed += 1;
      console.error('[classWaitlist] follow-up email could not be queued', error);
      await ClassWaitlistRepository.releaseFollowUp(person.signups);
    }
  }

  const skipped = wanted.size - sent - failed;
  console.log(
    `[classWaitlist] follow-up for category ${data.categoryId}: ${sent} sent, ${skipped} skipped, ${failed} failed`
  );
  return { sent, skipped, failed };
}

/**
 * The day-after email: thanks, a link to leave a Google review, and a link to
 * the mailing list for anyone who has not already asked to join it.
 *
 * Runs inside the daily `sendClassReminders` job, so it costs no extra
 * scheduled function. It goes out the morning after a registration's LAST
 * session. The review link used to sit in the morning-of reminder, before the
 * class had happened.
 *
 * Everyone who came gets the same request: Google forbids asking only happy
 * customers, or offering anything in return.
 *
 * It promotes the studio, so unlike the reminder it carries a "Stop these
 * emails" link and skips anyone who has used one.
 */
import {
  ClassRepository,
  EmailOptOutRepository,
  RegistrationRepository,
  getDb,
} from '@maple/firebase/database';
import { isE2ETestEmail, queueMail } from '@maple/firebase/functions';
import {
  isPrivateHoursClass,
  normalizeEmail,
  type Class,
  type Registration,
} from '@maple/ts/domain';
import { getEtDayWindow } from './et-day-window';

export const CLASS_FOLLOW_UP_TEMPLATE = 'class-follow-up';

/** Someone who comes often is not asked for a review after every class. */
export const FOLLOW_UP_QUIET_DAYS = 90;

/** The sign-up form on the public home page. */
const NEWSLETTER_URL = 'https://mapleandsprucefolkarts.com/#hmb-news';

export interface ClassFollowUpResult {
  emailsSent: number;
  /** Already had this email, for this class or another in the last 90 days */
  skippedRecentlyAsked: number;
  skippedOptedOut: number;
  /** Registrations whose email failed; the rest were still sent */
  failed: number;
}

export const EMPTY_FOLLOW_UP_RESULT: ClassFollowUpResult = {
  emailsSent: 0,
  skippedRecentlyAsked: 0,
  skippedOptedOut: 0,
  failed: 0,
};

/** When this registration's class is over: its own hour, or the last session. */
export function lastSessionStart(
  classEntity: Class,
  registration: Registration
): Date | undefined {
  if (isPrivateHoursClass(classEntity)) return registration.slotStart;
  return classEntity.sessions
    .map((s) => s.dateTime)
    .reduce<Date | undefined>((last, d) => (!last || d > last ? d : last), undefined);
}

async function askedRecently(
  registration: Registration,
  now: Date
): Promise<boolean> {
  if (registration.followUpSentAt) return true;
  const since = now.getTime() - FOLLOW_UP_QUIET_DAYS * 24 * 60 * 60 * 1000;
  const theirs = await RegistrationRepository.findAll({
    customerEmail: registration.customerEmail,
  });
  return theirs.some((r) => (r.followUpSentAt?.getTime() ?? 0) > since);
}

export async function runClassFollowUps(
  publishedClasses: Class[],
  urls: { review: string; portal: string },
  now: Date
): Promise<ClassFollowUpResult> {
  const result = { ...EMPTY_FOLLOW_UP_RESULT };
  const { start, end } = getEtDayWindow(now, -1);
  const wasYesterday = (d?: Date): boolean => !!d && d >= start && d <= end;

  // Staff may have marked yesterday's class completed already.
  const completed = await ClassRepository.findAll({ status: 'completed' });
  const classes = [...publishedClasses, ...completed].filter((c) =>
    c.sessions.some((s) => wasYesterday(s.dateTime))
  );
  if (classes.length === 0) return result;

  // Templates are loaded by hand (tools/seed-email-templates.ts). Mail queued
  // without one fails later, unseen, after everyone was marked as asked.
  const template = await getDb()
    .collection('email-templates')
    .doc(CLASS_FOLLOW_UP_TEMPLATE)
    .get();
  if (!template.exists) {
    console.error('[classFollowUp] Template is not loaded; nothing was sent');
    return result;
  }

  for (const classEntity of classes) {
    const registrations = (
      await RegistrationRepository.findByClassId(classEntity.id)
    ).filter(
      (r) =>
        r.status === 'confirmed' &&
        !!r.customerEmail &&
        // A gift's buyer was not there, and who was never gave us their email.
        !r.gift &&
        !isE2ETestEmail(r.customerEmail) &&
        wasYesterday(lastSessionStart(classEntity, r))
    );
    const optedOut = await EmailOptOutRepository.findOptedOut(
      registrations.map((r) => r.customerEmail)
    );

    // One at a time, so two registrations by one person see each other's stamp.
    for (const registration of registrations) {
      if (optedOut.has(normalizeEmail(registration.customerEmail))) {
        result.skippedOptedOut += 1;
        continue;
      }
      try {
        if (await askedRecently(registration, now)) {
          result.skippedRecentlyAsked += 1;
          continue;
        }
        const token = await EmailOptOutRepository.createLinkToken(
          registration.customerEmail
        );
        // Stamped first: if queuing fails they miss one email, which beats
        // getting it twice.
        await RegistrationRepository.markFollowUpSent(registration.id, now);
        await queueMail({
          to: registration.customerEmail,
          templateName: CLASS_FOLLOW_UP_TEMPLATE,
          sender: 'maple-spruce',
          data: {
            customerName: registration.customerName,
            className: classEntity.name,
            googleReviewUrl: urls.review,
            // In the fragment, so it never reaches a server log.
            optOutUrl: `${urls.portal}/email-opt-out#${token}`,
            ...(registration.marketingOptIn
              ? {}
              : { newsletterUrl: NEWSLETTER_URL }),
          },
        });
        result.emailsSent += 1;
      } catch (error) {
        result.failed += 1;
        console.error(
          `[classFollowUp] Failed for registration ${registration.id}`,
          error
        );
      }
    }
  }
  return result;
}

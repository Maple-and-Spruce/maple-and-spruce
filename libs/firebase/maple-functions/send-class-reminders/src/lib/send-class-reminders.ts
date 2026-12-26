/**
 * Send Class Reminders
 *
 * Two exports share the same business logic:
 *   - `sendClassReminders` — scheduled, daily 8:00 AM America/New_York.
 *   - `triggerClassReminders` — admin-only HTTPS callable; runs the
 *     same logic on demand. Useful for manual catch-up if the schedule
 *     ever misfires, and (importantly) gives integration tests a way to
 *     drive the function — the Firebase emulator doesn't expose
 *     `onSchedule` triggers via HTTP. Returns counters so the test can
 *     assert what was queued.
 *
 * Per run:
 *   1. Compute the today window in America/New_York (00:00–23:59 ET).
 *   2. Find every published class with at least one session inside the
 *      window.
 *   3. For each such class, find confirmed registrations and send a single
 *      reminder email per registration per session — keyed by the session's
 *      ISO `dateTime` so multi-session classes get one reminder per session.
 *   4. Stamp `reminderSentForSessions[sessionIso]` after queuing each email
 *      so a second run on the same day is a no-op (run-twice idempotent).
 *   5. Before the reminders: email staff about any class whose first session
 *      is 7 days out and whose confirmed seats are below its
 *      `minimumEnrollment` (once per class; see `under-minimum-alert.ts`).
 *
 *   6. The day after a registration's last session: email the customer a
 *      thank-you with the Google review link (see `class-follow-up.ts`).
 *
 *   7. Retry mailing list opt-ins that never reached MailerLite (see
 *      `retry-opt-ins.ts`).
 *
 *   8. Text the customers who asked for texts (see `class-texts.ts`).
 *
 * Emails are queued via the firestore-send-email extension by writing a doc
 * to the `mail` collection. The Handlebars template body lives in the
 * `email-templates/class-reminder` Firestore doc (seeded by
 * `tools/seed-email-templates.ts`). This function passes the data fields
 * the template renders against.
 *
 * Compliance:
 *   This is a transactional / relationship message under CAN-SPAM (a
 *   reminder for a class the customer paid for), with nothing promotional
 *   in it: the Google review link is in the day-after email, which has its
 *   own opt-out link. Physical address is included for legitimacy. No unsubscribe link — adding one would confuse
 *   recipients ("will I miss my class?") and is not required for
 *   relationship messages.
 *
 * Deployed to us-east4 via CI/CD pipeline.
 */
import { getApps, initializeApp } from 'firebase-admin/app';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineString } from 'firebase-functions/params';
import { isE2ETestEmail } from '@maple/firebase/functions';
import {
  ClassRepository,
  InstructorRepository,
  RegistrationRepository,
  getDb,
} from '@maple/firebase/database';
import type { Class, ClassSession, Registration } from '@maple/ts/domain';
import { isPrivateHoursClass } from '@maple/ts/domain';
import { TIMEZONE, getEtDayWindow } from './et-day-window';
import {
  EMPTY_FOLLOW_UP_RESULT,
  runClassFollowUps,
  type ClassFollowUpResult,
} from './class-follow-up';
import {
  EMPTY_TEXTS_RESULT,
  runClassTexts,
  twilioApiKeySecret,
  type ClassTextsResult,
} from './class-texts';
import {
  EMPTY_RETRY_RESULT,
  mailerLiteApiKey,
  retryMissedOptIns,
  type RetryOptInsResult,
} from './retry-opt-ins';
import {
  adminPortalUrl,
  runUnderMinimumAlerts,
  type UnderMinimumAlertResult,
} from './under-minimum-alert';
import {
  EMPTY_INSTRUCTOR_NOTES_RESULT,
  runInstructorClassNotes,
  type InstructorNotesResult,
} from './instructor-class-notes';

/**
 * Customer-visible default location. Falls back to this when a class doesn't
 * specify its own `location` field.
 */
const DEFAULT_CLASS_LOCATION = '688 Beulah Rd, Morgantown, WV 26508';


/**
 * Google review shortlink. Configured via Firebase string param so the
 * placeholder can be swapped without redeploying code once Katie pulls the
 * real CID from her Google Business Profile.
 *
 * TODO(reviews): replace the default with the real shortlink. To grab it:
 *   business.google.com → Maple & Spruce profile → "Get more reviews" →
 *   copy the short URL (looks like https://g.page/r/<CID>/review).
 */
export const googleReviewUrl = defineString('GOOGLE_REVIEW_URL', {
  description:
    'Google Business Profile review shortlink for the day-after class email',
  default: 'https://g.page/r/REPLACE_WITH_GOOGLE_CID/review',
});

/**
 * Counters returned from `runSendClassReminders` — exposed so the
 * admin-callable trigger and integration tests can assert behavior.
 */
export interface SendClassRemindersResult {
  /** Number of reminder emails queued in the `mail` collection */
  mailQueued: number;
  /** Skipped: registration already had a reminder for today's session */
  skippedAlreadySent: number;
  /** Skipped: registration was not in `confirmed` (paid) status */
  skippedNotPaid: number;
  /** Number of published classes that had a session inside today's window */
  classesWithSessionToday: number;
  /** The staff "below minimum enrollment" check for classes 7 days out */
  underMinimum: UnderMinimumAlertResult;
  /** Customer notes emailed to instructors for classes starting tomorrow */
  instructorNotes: InstructorNotesResult;
  /** Day-after emails for classes that finished yesterday */
  followUps: ClassFollowUpResult;
  /** Mailing list sign-ups that had not reached MailerLite, tried again */
  optInRetries: RetryOptInsResult;
  /** Texts, for customers who asked for them */
  texts: ClassTextsResult;
}

/**
 * [start, end] of "today" in ET, as JS `Date`s (UTC under the hood). Used to
 * bracket sessions whose `dateTime` falls inside today in ET.
 */
function getTodayWindow(now: Date): { start: Date; end: Date } {
  return getEtDayWindow(now, 0);
}

/**
 * Format a Date for display in the configured timezone.
 * Produces e.g. `"Saturday, May 23"`.
 */
function formatClassDate(d: Date): string {
  return d.toLocaleDateString('en-US', {
    timeZone: TIMEZONE,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });
}

/**
 * Format a Date as a human time in the configured timezone.
 * Produces e.g. `"2:00 PM"`.
 */
function formatClassTime(d: Date): string {
  return d.toLocaleTimeString('en-US', {
    timeZone: TIMEZONE,
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Pick the session of a class that falls inside today's window, if any.
 * Returns the earliest matching session — multi-session classes with two
 * sessions on the same day (rare) get one reminder for the earliest.
 */
function findSessionToday(
  classEntity: Class,
  start: Date,
  end: Date
): ClassSession | undefined {
  return [...classEntity.sessions]
    .sort((a, b) => a.dateTime.getTime() - b.dateTime.getTime())
    .find((s) => s.dateTime >= start && s.dateTime <= end);
}

/**
 * "Paid" for reminder purposes means `confirmed` — the customer paid (or
 * had a $0 free class confirmed) and is expected to attend. `pending` is
 * payment-in-flight and `cancelled`/`refunded`/`no-show` should not get a
 * reminder.
 */
function isPaidRegistration(reg: Registration): boolean {
  return reg.status === 'confirmed';
}

/**
 * Has this registration already been reminded for this specific session?
 * Reads the per-session map written by `markReminderSentForSession`.
 */
function hasReminderForSession(
  reg: Registration,
  sessionIso: string
): boolean {
  const map = reg.reminderSentForSessions;
  return Boolean(map && map[sessionIso]);
}

/**
 * Core business logic. Exported separately so the scheduled function and
 * the admin-callable share a single implementation, and so unit/integration
 * tests can drive it without going through Cloud Scheduler.
 */
export async function runSendClassReminders(
  now: Date = new Date()
): Promise<SendClassRemindersResult> {
  if (getApps().length === 0) {
    initializeApp();
  }

  const { start, end } = getTodayWindow(now);

  // Pull every published class. We can't query "session today" directly
  // because `sessions` is an array — the data set is small (a few dozen
  // active classes), so the in-memory filter is fine.
  const publishedClasses = await ClassRepository.findAll({
    status: 'published',
  });

  // Staff alert for classes a week out that are below their minimum. Runs
  // before the reminders so a quiet reminder day still checks, and is fenced
  // off so a failure here never costs a student their reminder.
  let underMinimum: UnderMinimumAlertResult;
  try {
    underMinimum = await runUnderMinimumAlerts(publishedClasses, now);
  } catch (error) {
    console.error('[sendClassReminders] Under-minimum check failed', error);
    underMinimum = {
      classesChecked: 0,
      alertsSent: 0,
      skippedMinimumMet: 0,
      skippedAlreadyAlerted: 0,
    };
  }

  // Customer notes to each instructor whose class starts tomorrow (#325).
  // Fenced off like the alert above.
  let instructorNotes: InstructorNotesResult;
  try {
    instructorNotes = await runInstructorClassNotes(publishedClasses, now);
  } catch (error) {
    console.error('[sendClassReminders] Instructor notes failed', error);
    instructorNotes = { ...EMPTY_INSTRUCTOR_NOTES_RESULT };
  }

  // Fenced off the same way: a review request must never cost a reminder.
  let followUps: ClassFollowUpResult;
  try {
    followUps = await runClassFollowUps(
      publishedClasses,
      { review: googleReviewUrl.value(), portal: adminPortalUrl.value() },
      now
    );
  } catch (error) {
    console.error('[sendClassReminders] Class follow-ups failed', error);
    followUps = { ...EMPTY_FOLLOW_UP_RESULT };
  }

  let optInRetries: RetryOptInsResult;
  try {
    optInRetries = await retryMissedOptIns(now);
  } catch (error) {
    console.error('[sendClassReminders] Opt-in retries failed', error);
    optInRetries = { ...EMPTY_RETRY_RESULT };
  }

  let texts: ClassTextsResult;
  try {
    texts = await runClassTexts(
      publishedClasses,
      googleReviewUrl.value(),
      now
    );
  } catch (error) {
    console.error('[sendClassReminders] Texts failed', error);
    texts = { ...EMPTY_TEXTS_RESULT };
  }

  const todayClasses = publishedClasses
    .map((c) => ({ class: c, session: findSessionToday(c, start, end) }))
    .filter(
      (entry): entry is { class: Class; session: ClassSession } =>
        entry.session !== undefined
    );

  if (todayClasses.length === 0) {
    console.log(
      `[sendClassReminders] No published classes with sessions on ${start.toISOString()} (ET window). Nothing to do.`
    );
    return {
      mailQueued: 0,
      skippedAlreadySent: 0,
      skippedNotPaid: 0,
      classesWithSessionToday: 0,
      underMinimum,
      instructorNotes,
      followUps,
      optInRetries,
      texts,
    };
  }

  const db = getDb();
  let mailQueued = 0;
  let skippedAlreadySent = 0;
  let skippedNotPaid = 0;

  for (const { class: classEntity, session } of todayClasses) {
    const instructorName = classEntity.instructorId
      ? (await InstructorRepository.findById(classEntity.instructorId))?.name
      : undefined;

    const privateHours = isPrivateHoursClass(classEntity);

    const registrations = await RegistrationRepository.findByClassId(
      classEntity.id
    );

    for (const reg of registrations) {
      if (!isPaidRegistration(reg)) {
        skippedNotPaid += 1;
        continue;
      }
      // A private-hours group is reminded about its own hour, and only on the
      // day of that hour. A seat registration gets today's class session.
      const sessionStart = privateHours ? reg.slotStart : session.dateTime;
      if (!sessionStart || sessionStart < start || sessionStart > end) {
        continue;
      }
      const sessionIso = sessionStart.toISOString();
      if (hasReminderForSession(reg, sessionIso)) {
        skippedAlreadySent += 1;
        continue;
      }
      // Skip dev-DB rows created by the registration-e2e suite — the
      // dev project's Send Email extension uses real Gmail SMTP and
      // would NXDOMAIN-bounce against the `.test` TLD recipients.
      if (isE2ETestEmail(reg.customerEmail)) {
        console.log(
          `[sendClassReminders] Skipping E2E test registration ${reg.id} (${reg.customerEmail})`
        );
        continue;
      }

      // Build the data payload. Drop optional fields when missing so the
      // template doesn't render `undefined` placeholders.
      const data: Record<string, string> = {
        customerName: reg.customerName,
        className: classEntity.name,
        classDate: formatClassDate(sessionStart),
        classStartTime: formatClassTime(sessionStart),
        classLocation: classEntity.location || DEFAULT_CLASS_LOCATION,
      };
      if (instructorName) {
        data['instructorName'] = instructorName;
      }

      // A gift: the person coming is reminded when we were told their email.
      // Otherwise the buyer is, and passes it on.
      let to = reg.customerEmail;
      if (reg.gift) {
        if (reg.gift.sendTo === 'recipient' && reg.gift.recipientEmail) {
          to = reg.gift.recipientEmail;
          data['customerName'] = reg.gift.recipientName;
        } else {
          data['giftFor'] = reg.gift.recipientName;
        }
      }

      // Queue email via firestore-send-email extension. The template body
      // lives in `email-templates/class-reminder`.
      await db.collection('mail').add({
        to,
        template: {
          name: 'class-reminder',
          data,
        },
      });

      await RegistrationRepository.markReminderSentForSession(
        reg.id,
        sessionIso,
        now
      );

      mailQueued += 1;
    }
  }

  console.log(
    `[sendClassReminders] Queued ${mailQueued} reminder email(s); skipped ${skippedAlreadySent} already-sent, ${skippedNotPaid} not-paid; covered ${todayClasses.length} class(es) with sessions today.`
  );

  return {
    mailQueued,
    skippedAlreadySent,
    skippedNotPaid,
    classesWithSessionToday: todayClasses.length,
    underMinimum,
    instructorNotes,
    followUps,
    optInRetries,
    texts,
  };
}

/**
 * Scheduled trigger — runs daily at 08:00 America/New_York.
 */
export const sendClassReminders = onSchedule(
  {
    schedule: '0 8 * * *', // 8:00 AM every day
    timeZone: TIMEZONE,
    region: 'us-east4',
    secrets: [mailerLiteApiKey, twilioApiKeySecret],
  },
  async () => {
    await runSendClassReminders(new Date());
  }
);

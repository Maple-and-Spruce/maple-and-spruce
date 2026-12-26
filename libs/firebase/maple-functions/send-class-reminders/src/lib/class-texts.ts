/**
 * Texts for customers who ticked "Text me class reminders and a review link":
 * one the morning of the FIRST session, and one the morning after the last
 * with the Google review link. Both are on top of the emails.
 *
 * Two per class is a promise, made on the form, in the site's Text Message
 * Terms and in the campaign the carriers approved. That is why a six-week
 * class gets one reminder text, though it gets six reminder emails.
 *
 * Off until all three Twilio ids are set (`.env.dev` / `.env.prod`). Runs
 * inside the daily 8 AM `sendClassReminders` job; the law allows texts from 8.
 */
import { defineSecret, defineString } from 'firebase-functions/params';
import {
  ClassRepository,
  RegistrationRepository,
} from '@maple/firebase/database';
import { isE2ETestEmail } from '@maple/firebase/functions';
import { sendText, TwilioError, type TwilioConfig } from '@maple/firebase/twilio';
import {
  isPrivateHoursClass,
  toUsPhoneE164,
  type Class,
  type Registration,
} from '@maple/ts/domain';
import { FOLLOW_UP_QUIET_DAYS, lastSessionStart } from './class-follow-up';
import { getEtDayWindow, TIMEZONE } from './et-day-window';

/** Bound to the schedule here, and to `triggerClassReminders` by name. */
export const twilioApiKeySecret = defineSecret('TWILIO_API_KEY_SECRET');
const accountSid = defineString('TWILIO_ACCOUNT_SID', { default: '' });
const apiKeySid = defineString('TWILIO_API_KEY_SID', { default: '' });
const messagingServiceSid = defineString('TWILIO_MESSAGING_SERVICE_SID', {
  default: '',
});
const baseUrl = defineString('TWILIO_BASE_URL', {
  default: 'https://api.twilio.com',
});

/** A late "today at 10" is worse than none. */
const VALID_FOR_SECONDS = 2 * 60 * 60;

/** Each failure can take 8 seconds, so stop when Twilio is plainly down. */
const MAX_FAILURES = 3;

export interface ClassTextsResult {
  remindersSent: number;
  reviewsSent: number;
  /** Replied STOP, or the number cannot get texts */
  refused: number;
  failed: number;
}

export const EMPTY_TEXTS_RESULT: ClassTextsResult = {
  remindersSent: 0,
  reviewsSent: 0,
  refused: 0,
  failed: 0,
};

/** The longest class name that keeps a text to one billed message. */
const MAX_CLASS_NAME = 40;

/**
 * Plain characters only: one curly quote or emoji more than halves how much
 * fits in a message, and doubles the price.
 */
function plainClassName(name: string): string {
  const plain = name
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .normalize('NFKD')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length <= MAX_CLASS_NAME
    ? plain
    : `${plain.slice(0, MAX_CLASS_NAME - 3).trim()}...`;
}

export function reminderText(className: string, start: Date): string {
  const time = start
    .toLocaleTimeString('en-US', {
      timeZone: TIMEZONE,
      hour: 'numeric',
      minute: '2-digit',
    })
    // Newer Node puts a special narrow space before AM/PM.
    .replace(/\s/g, ' ');
  return `Maple & Spruce: ${plainClassName(className)} is today at ${time}. Questions? Text 304-314-4506. Reply STOP to end.`;
}

export function reviewText(className: string, reviewUrl: string): string {
  return `Maple & Spruce: Thanks for coming to ${plainClassName(className)}! Leave a review: ${reviewUrl} Reply STOP to end.`;
}

/** When this registration's class begins: its own hour, or the first session. */
function firstSessionStart(
  classEntity: Class,
  registration: Registration
): Date | undefined {
  if (isPrivateHoursClass(classEntity)) return registration.slotStart;
  return classEntity.sessions
    .map((s) => s.dateTime)
    .reduce<Date | undefined>(
      (first, d) => (!first || d < first ? d : first),
      undefined
    );
}

function twilioConfig(): TwilioConfig | undefined {
  const config = {
    baseUrl: baseUrl.value(),
    accountSid: accountSid.value().trim(),
    apiKeySid: apiKeySid.value().trim(),
    messagingServiceSid: messagingServiceSid.value().trim(),
  };
  if (!config.accountSid || !config.apiKeySid || !config.messagingServiceSid) {
    return undefined;
  }
  return { ...config, apiKeySecret: twilioApiKeySecret.value() };
}

/** Texted a review link in the last 90 days, for any class. */
async function reviewTextedRecently(
  registration: Registration,
  now: Date
): Promise<boolean> {
  const since = now.getTime() - FOLLOW_UP_QUIET_DAYS * 24 * 60 * 60 * 1000;
  const theirs = await RegistrationRepository.findAll({
    customerEmail: registration.customerEmail,
  });
  return theirs.some((r) => (r.textReviewSentAt?.getTime() ?? 0) > since);
}

export async function runClassTexts(
  publishedClasses: Class[],
  reviewUrl: string,
  now: Date
): Promise<ClassTextsResult> {
  const result = { ...EMPTY_TEXTS_RESULT };
  const config = twilioConfig();
  if (!config) return result;

  const today = getEtDayWindow(now, 0);
  const yesterday = getEtDayWindow(now, -1);
  const within = (d: Date | undefined, w: { start: Date; end: Date }): boolean =>
    !!d && d >= w.start && d <= w.end;

  // Staff may have marked yesterday's class completed already.
  const completed = await ClassRepository.findAll({ status: 'completed' });
  const classes = [...publishedClasses, ...completed].filter((c) =>
    c.sessions.some(
      (s) => within(s.dateTime, today) || within(s.dateTime, yesterday)
    )
  );

  for (const classEntity of classes) {
    const registrations = (
      await RegistrationRepository.findByClassId(classEntity.id)
    ).filter(
      (r) =>
        r.status === 'confirmed' &&
        r.textOptIn === true &&
        !isE2ETestEmail(r.customerEmail)
    );
    for (const kind of ['reminder', 'review'] as const) {
      const field =
        kind === 'reminder' ? 'textReminderSentAt' : 'textReviewSentAt';
      // By number: someone who registered twice still gets one text.
      const reached = new Set(
        registrations
          .filter((r) => r[field])
          .map((r) => toUsPhoneE164(r.customerPhone))
      );

      for (const registration of registrations) {
        const to = toUsPhoneE164(registration.customerPhone);
        const start =
          kind === 'reminder'
            ? firstSessionStart(classEntity, registration)
            : lastSessionStart(classEntity, registration);
        const due = within(start, kind === 'reminder' ? today : yesterday);
        if (!to || !start || !due || reached.has(to)) continue;

        try {
          if (
            kind === 'review' &&
            (await reviewTextedRecently(registration, now))
          ) {
            continue;
          }
          // Stamped first: a crash in between costs one text, which beats
          // sending it twice.
          await RegistrationRepository.setTextSent(registration.id, field, now);
          await sendText(config, {
            to,
            body:
              kind === 'reminder'
                ? reminderText(classEntity.name, start)
                : reviewText(classEntity.name, reviewUrl),
            validForSeconds: VALID_FOR_SECONDS,
          });
          reached.add(to);
          result[kind === 'reminder' ? 'remindersSent' : 'reviewsSent'] += 1;
        } catch (error) {
          if (error instanceof TwilioError && error.isPermanent) {
            reached.add(to);
            result.refused += 1;
            continue;
          }
          result.failed += 1;
          console.error(
            `[classTexts] ${kind} failed for registration ${registration.id}`,
            error
          );
          // Twilio said no, so nothing went out: let a second run try again.
          // After a timeout we cannot know, so the stamp stays.
          if (error instanceof TwilioError) {
            await RegistrationRepository.setTextSent(
              registration.id,
              field,
              null
            );
          }
          if (result.failed >= MAX_FAILURES) return result;
        }
      }
    }
  }
  return result;
}

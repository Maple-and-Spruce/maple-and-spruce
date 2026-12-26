/**
 * Texts for customers who ticked one of the two "Text me" boxes at checkout:
 * one the morning of the FIRST session, and a thank-you with the Google review
 * link after the last (`thankYouDueAt`). Both are on top of the emails.
 *
 * Two per class is a promise, made on the form, in the site's Text Message
 * Terms and in the campaign the carriers approved. That is why a six-week
 * class gets one reminder text, though it gets six reminder emails.
 *
 * Off until all three Twilio ids are set (`.env.dev` / `.env.prod`). Reminders
 * go out with the daily 8 AM `sendClassReminders` job; the law allows texts
 * from 8. Thank-yous also run every half hour through the day, from
 * `sendClassThankYouTexts`.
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
  normalizeEmail,
  toUsPhoneE164,
  type Class,
  type Registration,
} from '@maple/ts/domain';
import { lastSessionStart } from './class-follow-up';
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

/** A class that ends later than this waits for the morning. */
const LATEST_SAME_DAY_END = 18 * 60; // 6 PM, in minutes
const HOUR_MS = 60 * 60 * 1000;

/**
 * When to thank someone: an hour after their class ends if that is by 6 PM,
 * otherwise the next morning, so nobody is texted at night.
 */
export function thankYouDueAt(start: Date, durationMinutes: number): Date {
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const startDay = getEtDayWindow(start);
  const [hour, minute] = end
    .toLocaleTimeString('en-US', {
      timeZone: TIMEZONE,
      hourCycle: 'h23',
      hour: '2-digit',
      minute: '2-digit',
    })
    .split(':')
    .map(Number);
  if (end <= startDay.end && hour * 60 + minute <= LATEST_SAME_DAY_END) {
    return new Date(end.getTime() + HOUR_MS);
  }
  // Seven hours past midnight is 6 to 8 AM whatever the clocks do, so the
  // 8 AM run, the first of the day, always finds it due.
  return new Date(getEtDayWindow(start, 1).start.getTime() + 7 * HOUR_MS);
}

/** Past this, a missed thank-you is too late to be worth sending. */
const THANK_YOU_WINDOW_MS = 36 * HOUR_MS;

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

/** False until Twilio is set up. */
export function classTextsEnabled(): boolean {
  return !!twilioConfig();
}

/**
 * Everyone ever texted for a review, by number and by email. Asked once, a
 * customer is never texted for one again, whatever they book next.
 */
async function everAskedForReview(): Promise<{
  numbers: Set<string | undefined>;
  emails: Set<string>;
}> {
  const asked = await RegistrationRepository.findTextedForReview();
  return {
    numbers: new Set(asked.map((r) => toUsPhoneE164(r.customerPhone))),
    emails: new Set(asked.map((r) => normalizeEmail(r.customerEmail))),
  };
}

export async function runClassTexts(
  publishedClasses: Class[],
  reviewUrl: string,
  now: Date,
  kinds: ReadonlyArray<'reminder' | 'review'> = ['reminder', 'review']
): Promise<ClassTextsResult> {
  const result = { ...EMPTY_TEXTS_RESULT };
  const config = twilioConfig();
  if (!config) return result;

  const today = getEtDayWindow(now);
  const isDue = (
    kind: 'reminder' | 'review',
    classEntity: Class,
    start: Date
  ): boolean => {
    if (kind === 'reminder') return start >= today.start && start <= today.end;
    const late =
      now.getTime() -
      thankYouDueAt(start, classEntity.durationMinutes).getTime();
    return late >= 0 && late < THANK_YOU_WINDOW_MS;
  };

  // Staff may have marked a class completed as soon as it ended.
  const completed = await ClassRepository.findAll({ status: 'completed' });
  const classes = [...publishedClasses, ...completed].filter((c) =>
    c.sessions.some((s) => kinds.some((kind) => isDue(kind, c, s.dateTime)))
  );

  // Read once, and only on a run that might ask someone.
  let asked: Awaited<ReturnType<typeof everAskedForReview>> | undefined;

  for (const classEntity of classes) {
    const registrations = (
      await RegistrationRepository.findByClassId(classEntity.id)
    ).filter(
      (r) =>
        r.status === 'confirmed' &&
        // The number is the buyer's, and someone else is coming.
        !r.gift &&
        !isE2ETestEmail(r.customerEmail)
    );
    for (const kind of kinds) {
      const field =
        kind === 'reminder' ? 'textReminderSentAt' : 'textReviewSentAt';
      // By number: someone who registered twice still gets one text.
      const reached = new Set(
        registrations
          .filter((r) => r[field])
          .map((r) => toUsPhoneE164(r.customerPhone))
      );

      for (const registration of registrations) {
        const wanted =
          kind === 'reminder'
            ? registration.textReminderOptIn
            : registration.textReviewOptIn;
        if (wanted !== true) continue;
        const to = toUsPhoneE164(registration.customerPhone);
        const start =
          kind === 'reminder'
            ? firstSessionStart(classEntity, registration)
            : lastSessionStart(classEntity, registration);
        if (!to || !start || reached.has(to)) continue;
        if (!isDue(kind, classEntity, start)) continue;

        try {
          if (kind === 'review') {
            asked ??= await everAskedForReview();
            const email = normalizeEmail(registration.customerEmail);
            if (asked.numbers.has(to) || asked.emails.has(email)) continue;
            asked.numbers.add(to);
            asked.emails.add(email);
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

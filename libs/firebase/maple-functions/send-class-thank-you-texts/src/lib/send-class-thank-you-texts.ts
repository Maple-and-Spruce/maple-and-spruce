/**
 * Every half hour through the day: text a thank-you and the Google review link
 * to customers whose class ended an hour ago (see `class-texts.ts`).
 *
 * Its own schedule because `sendClassReminders` runs once, at 8 AM. That run
 * thanks people from evening classes and picks up anyone missed here. Reads
 * nothing while texts are switched off.
 *
 * In dev, run it by hand with `triggerClassReminders`.
 */
import { getApps, initializeApp } from 'firebase-admin/app';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { ClassRepository } from '@maple/firebase/database';
import {
  classTextsEnabled,
  googleReviewUrl,
  runClassTexts,
  twilioApiKeySecret,
} from '@maple/firebase/maple-functions/send-class-reminders';

export const sendClassThankYouTexts = onSchedule(
  {
    // 10:00 AM to 7:30 PM. A class ending at 6 PM, the latest, is due at 7.
    schedule: '0,30 10-19 * * *',
    timeZone: 'America/New_York',
    region: 'us-east4',
    secrets: [twilioApiKeySecret],
  },
  async () => {
    if (!classTextsEnabled()) return;
    if (getApps().length === 0) initializeApp();
    const result = await runClassTexts(
      await ClassRepository.findAll({ status: 'published' }),
      googleReviewUrl.value(),
      new Date(),
      ['review']
    );
    console.log('[sendClassThankYouTexts]', result);
  }
);

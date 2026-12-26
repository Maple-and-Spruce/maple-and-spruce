import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Class, Registration } from '@maple/ts/domain';

const mocks = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  findClasses: vi.fn(),
  findByClassId: vi.fn(),
  findTextedForReview: vi.fn(),
  setTextSent: vi.fn(),
  sendText: vi.fn(),
}));

vi.mock('firebase-functions/params', () => ({
  defineSecret: () => ({ value: () => 'secret' }),
  defineString: (name: string) => ({ value: () => mocks.params[name] ?? '' }),
}));
vi.mock('@maple/firebase/database', () => ({
  ClassRepository: { findAll: mocks.findClasses },
  RegistrationRepository: {
    findByClassId: mocks.findByClassId,
    findTextedForReview: mocks.findTextedForReview,
    setTextSent: mocks.setTextSent,
  },
}));
vi.mock('@maple/firebase/functions', () => ({
  isE2ETestEmail: (email: string) => email.endsWith('.test'),
}));
vi.mock('@maple/firebase/twilio', async (original) => ({
  ...(await original<typeof import('@maple/firebase/twilio')>()),
  sendText: mocks.sendText,
}));

import { TwilioError } from '@maple/firebase/twilio';
import {
  reminderText,
  reviewText,
  runClassTexts,
  thankYouDueAt,
} from './class-texts';

// Sunday 2030-06-16, 8 AM Eastern: the scheduled run.
const NOW = new Date('2030-06-16T12:00:00.000Z');
const TODAY = new Date('2030-06-16T18:00:00.000Z');
const YESTERDAY = new Date('2030-06-15T22:00:00.000Z');
const LAST_WEEK = new Date('2030-06-09T18:00:00.000Z');
const NEXT_WEEK = new Date('2030-06-23T18:00:00.000Z');
const REVIEW_URL = 'https://g.page/r/CVjnXa8bifPBEBM/review';

const cls = (sessions: Date[], over: Partial<Class> = {}): Class =>
  ({
    id: 'class-1',
    name: 'Basket Weaving',
    status: 'published',
    durationMinutes: 90,
    sessions: sessions.map((dateTime) => ({ dateTime })),
    ...over,
  }) as Class;

const reg = (id: string, over: Partial<Registration> = {}): Registration =>
  ({
    id,
    classId: 'class-1',
    customerEmail: `${id}@example.com`,
    customerPhone: '(304) 555-0123',
    textReminderOptIn: true,
    textReviewOptIn: true,
    status: 'confirmed',
    ...over,
  }) as Registration;

const run = (...classes: Class[]) => runClassTexts(classes, REVIEW_URL, NOW);
const sent = () => mocks.sendText.mock.calls.map(([, text]) => text);

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.params = {
    TWILIO_ACCOUNT_SID: 'AC1',
    TWILIO_API_KEY_SID: 'SK1',
    TWILIO_MESSAGING_SERVICE_SID: 'MG1',
  };
  mocks.findClasses.mockResolvedValue([]);
  mocks.findTextedForReview.mockResolvedValue([]);
  mocks.findByClassId.mockResolvedValue([reg('a')]);
});

describe('runClassTexts', () => {
  it.each([
    'TWILIO_ACCOUNT_SID',
    'TWILIO_API_KEY_SID',
    'TWILIO_MESSAGING_SERVICE_SID',
  ])('is off without %s', async (name) => {
    mocks.params[name] = '';
    expect((await run(cls([TODAY]))).remindersSent).toBe(0);
    expect(mocks.findByClassId).not.toHaveBeenCalled();
    expect(mocks.sendText).not.toHaveBeenCalled();
  });

  it('reminds on the day of the class, and stamps it first', async () => {
    const result = await run(cls([TODAY]));
    expect(result).toEqual({ remindersSent: 1, reviewsSent: 0, refused: 0, failed: 0 });
    expect(sent()[0]).toMatchObject({
      to: '+13045550123',
      body: 'Maple & Spruce: Basket Weaving is today at 2:00 PM. Questions? Text 304-314-4506. Reply STOP to end.',
    });
    expect(mocks.setTextSent).toHaveBeenCalledWith('a', 'textReminderSentAt', NOW);
    expect(mocks.setTextSent.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.sendText.mock.invocationCallOrder[0]
    );
  });

  it('sends no more than two for a class of many weeks', async () => {
    // A later session gets no reminder, and a middle one no review link.
    expect(await run(cls([LAST_WEEK, TODAY, NEXT_WEEK]))).toMatchObject({ remindersSent: 0 });
    expect(await run(cls([LAST_WEEK, YESTERDAY, NEXT_WEEK]))).toMatchObject({ reviewsSent: 0 });
    expect(mocks.sendText).not.toHaveBeenCalled();
    expect(await run(cls([TODAY, NEXT_WEEK]))).toMatchObject({ remindersSent: 1 });
    expect(await run(cls([LAST_WEEK, YESTERDAY]))).toMatchObject({ reviewsSent: 1 });
  });

  it('sends the review link the morning after, also when marked completed', async () => {
    mocks.findClasses.mockResolvedValue([cls([YESTERDAY], { status: 'completed' })]);
    expect((await run()).reviewsSent).toBe(1);
    expect(sent()[0].body).toContain(REVIEW_URL);
    expect(mocks.setTextSent).toHaveBeenCalledWith('a', 'textReviewSentAt', NOW);
  });

  it('uses the booked hour for private hours', async () => {
    mocks.findByClassId.mockResolvedValue([
      reg('mine', { slotStart: TODAY }),
      reg('later', { slotStart: NEXT_WEEK, customerPhone: '3045550124' }),
    ]);
    await run(cls([LAST_WEEK, TODAY, NEXT_WEEK], { format: 'privateHours' }));
    expect(sent().map((t) => t.to)).toEqual(['+13045550123']);
  });

  it('texts only people who asked, are coming, and gave a usable number', async () => {
    mocks.findByClassId.mockResolvedValue([
      reg('never-asked', { textReminderOptIn: undefined }),
      reg('said-no', { textReminderOptIn: false }),
      reg('cancelled', { status: 'cancelled' }),
      reg('gift', { gift: { recipientName: 'Olive', sendTo: 'buyer' } }),
      reg('no-phone', { customerPhone: undefined }),
      reg('foreign', { customerPhone: '+44 20 7946 0958' }),
      reg('e2e', { customerEmail: 'x@maplespruce.test' }),
      reg('already', { textReminderSentAt: NOW, customerPhone: '3045550199' }),
    ]);
    await run(cls([TODAY]));
    expect(mocks.sendText).not.toHaveBeenCalled();
  });

  it('texts a number once, however many registrations it has', async () => {
    mocks.findByClassId.mockResolvedValue([reg('a'), reg('b')]);
    expect((await run(cls([TODAY]))).remindersSent).toBe(1);
  });

  it('sends each kind only to people who ticked that box', async () => {
    mocks.findByClassId.mockResolvedValue([
      reg('reminders', { textReviewOptIn: false }),
      reg('review', { textReminderOptIn: false, customerPhone: '3045550124' }),
    ]);
    await run(cls([TODAY]));
    expect(sent().map((t) => t.to)).toEqual(['+13045550123']);
    mocks.sendText.mockClear();
    await run(cls([YESTERDAY]));
    expect(sent().map((t) => t.to)).toEqual(['+13045550124']);
  });

  it.each([
    ['the same email', { customerEmail: 'A@example.com', customerPhone: undefined }],
    ['the same number', { customerEmail: 'other@example.com', customerPhone: '304-555-0123' }],
  ])('never asks twice for a review: %s, however long ago', async (_what, before) => {
    mocks.findTextedForReview.mockResolvedValue([
      reg('old', { ...before, textReviewSentAt: new Date('2027-01-05') }),
    ]);
    expect((await run(cls([YESTERDAY]))).reviewsSent).toBe(0);
    expect(mocks.setTextSent).not.toHaveBeenCalled();
    // A reminder for their next class is still welcome.
    expect((await run(cls([TODAY]))).remindersSent).toBe(1);
  });

  it('asks once when someone finished two classes the same day', async () => {
    mocks.findByClassId.mockImplementation(async (id: string) => [
      reg(`r-${id}`, { customerEmail: 'robin@example.com' }),
    ]);
    const two = [cls([YESTERDAY]), cls([YESTERDAY], { id: 'class-2' })];
    expect((await run(...two)).reviewsSent).toBe(1);
    expect(mocks.findTextedForReview).toHaveBeenCalledTimes(1);
  });

  it('accepts a STOP and does not try again', async () => {
    mocks.sendText.mockRejectedValue(new TwilioError(400, 21610));
    expect(await run(cls([TODAY]))).toMatchObject({ refused: 1, failed: 0 });
    expect(mocks.setTextSent).toHaveBeenCalledTimes(1);
  });

  it('takes the stamp back when Twilio did not accept it', async () => {
    mocks.sendText.mockRejectedValue(new TwilioError(503, undefined));
    expect((await run(cls([TODAY]))).failed).toBe(1);
    expect(mocks.setTextSent).toHaveBeenLastCalledWith('a', 'textReminderSentAt', null);
  });

  it('keeps the stamp after a timeout, when it may have gone out', async () => {
    mocks.sendText.mockRejectedValue(new Error('timeout'));
    await run(cls([TODAY]));
    expect(mocks.setTextSent).toHaveBeenCalledTimes(1);
  });

  it('gives up after three failures', async () => {
    mocks.sendText.mockRejectedValue(new TwilioError(503, undefined));
    mocks.findByClassId.mockResolvedValue(
      [1, 2, 3, 4, 5].map((n) => reg(`r${n}`, { customerPhone: `304555010${n}` }))
    );
    expect((await run(cls([TODAY]))).failed).toBe(3);
    expect(mocks.sendText).toHaveBeenCalledTimes(3);
  });
});

describe('when a thank-you goes out', () => {
  // [what, start, minutes, due], all Eastern.
  it.each([
    ['an hour after a morning class', '2030-06-16T10:00-04:00', 90, '2030-06-16T12:30-04:00'],
    ['still the same day when it ends right at 6', '2030-06-16T16:00-04:00', 120, '2030-06-16T19:00-04:00'],
    ['the next morning when it ends just after 6', '2030-06-16T16:01-04:00', 120, '2030-06-17T07:00-04:00'],
    ['the next morning for an evening class', '2030-06-16T18:00-04:00', 120, '2030-06-17T07:00-04:00'],
    ['the next morning when it runs past midnight', '2030-06-16T23:00-04:00', 90, '2030-06-17T07:00-04:00'],
    ['by Eastern time in winter too', '2030-01-16T16:00-05:00', 120, '2030-01-16T19:00-05:00'],
    // Clocks change overnight. The 8 AM run must still find it due.
    ['by 8 AM when the clocks go forward', '2030-03-09T18:00-05:00', 90, '2030-03-10T08:00-04:00'],
    ['by 8 AM when the clocks go back', '2030-11-02T18:00-04:00', 90, '2030-11-03T06:00-05:00'],
  ])('%s', (_what, start, minutes, due) => {
    expect(thankYouDueAt(new Date(start), minutes)).toEqual(new Date(due));
  });

  // A 10:00 to 11:30 class on the 16th.
  const morning = cls([new Date('2030-06-16T10:00-04:00')]);
  const at = (time: string) =>
    runClassTexts([morning], REVIEW_URL, new Date(time), ['review']);

  it('waits the hour, then sends once at the next half-hourly run', async () => {
    expect((await at('2030-06-16T12:00-04:00')).reviewsSent).toBe(0);
    expect((await at('2030-06-16T12:30-04:00')).reviewsSent).toBe(1);
    mocks.findByClassId.mockResolvedValue([reg('a', { textReviewSentAt: NOW })]);
    expect((await at('2030-06-16T13:00-04:00')).reviewsSent).toBe(0);
  });

  it('is picked up the next morning if the day was missed, but not days later', async () => {
    expect((await at('2030-06-17T08:00-04:00')).reviewsSent).toBe(1);
    expect((await at('2030-06-18T08:00-04:00')).reviewsSent).toBe(0);
  });

  it('never sends reminders from the half-hourly run', async () => {
    expect((await at('2030-06-16T12:30-04:00')).remindersSent).toBe(0);
  });
});

describe('the wording', () => {
  const longest = 'Stained Glass: “Winter Birds” – Studio Series for Beginners ❄️ and more';

  it('fits one plain message, whatever the class is called', () => {
    for (const body of [
      reminderText(longest, new Date('2030-06-16T16:30:00.000Z')),
      reviewText(longest, REVIEW_URL),
    ]) {
      expect(body.length).toBeLessThanOrEqual(160);
      expect(body).toMatch(/^[\x20-\x7E]+$/);
      expect(body).toMatch(/^Maple & Spruce: .*Reply STOP to end\.$/);
    }
  });
});

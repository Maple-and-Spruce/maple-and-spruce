import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Class, Registration } from '@maple/ts/domain';

const mocks = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  findClasses: vi.fn(),
  findByClassId: vi.fn(),
  findRegistrations: vi.fn(),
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
    findAll: mocks.findRegistrations,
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
import { reminderText, reviewText, runClassTexts } from './class-texts';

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
    sessions: sessions.map((dateTime) => ({ dateTime })),
    ...over,
  }) as Class;

const reg = (id: string, over: Partial<Registration> = {}): Registration =>
  ({
    id,
    classId: 'class-1',
    customerEmail: `${id}@example.com`,
    customerPhone: '(304) 555-0123',
    textOptIn: true,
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
  mocks.findRegistrations.mockResolvedValue([]);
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
      reg('never-asked', { textOptIn: undefined }),
      reg('said-no', { textOptIn: false }),
      reg('cancelled', { status: 'cancelled' }),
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

  it('asks a regular for a review once in 90 days', async () => {
    mocks.findRegistrations.mockResolvedValue([reg('old', { textReviewSentAt: LAST_WEEK })]);
    expect((await run(cls([YESTERDAY]))).reviewsSent).toBe(0);
    expect(mocks.setTextSent).not.toHaveBeenCalled();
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

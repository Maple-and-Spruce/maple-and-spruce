import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Class, Registration } from '@maple/ts/domain';

const mocks = vi.hoisted(() => ({
  findClasses: vi.fn(),
  findByClassId: vi.fn(),
  findRegistrations: vi.fn(),
  markFollowUpSent: vi.fn(),
  findOptedOut: vi.fn(),
  createLinkToken: vi.fn(),
  queueMail: vi.fn(),
  templateExists: true,
}));

vi.mock('@maple/firebase/database', () => ({
  ClassRepository: { findAll: mocks.findClasses },
  RegistrationRepository: {
    findByClassId: mocks.findByClassId,
    findAll: mocks.findRegistrations,
    markFollowUpSent: mocks.markFollowUpSent,
  },
  EmailOptOutRepository: {
    findOptedOut: mocks.findOptedOut,
    createLinkToken: mocks.createLinkToken,
  },
  getDb: () => ({
    collection: () => ({
      doc: () => ({ get: async () => ({ exists: mocks.templateExists }) }),
    }),
  }),
}));
vi.mock('@maple/firebase/functions', () => ({
  isE2ETestEmail: (email: string) => email.endsWith('.test'),
  queueMail: mocks.queueMail,
}));

import { runClassFollowUps } from './class-follow-up';

// Sunday 2030-06-16, 8 AM Eastern: the scheduled run.
const NOW = new Date('2030-06-16T12:00:00.000Z');
const YESTERDAY = new Date('2030-06-15T22:00:00.000Z');
const LATE_YESTERDAY = new Date('2030-06-16T01:00:00.000Z'); // 9 PM ET
const TODAY = new Date('2030-06-16T18:00:00.000Z');
const LAST_WEEK = new Date('2030-06-08T22:00:00.000Z');
const URLS = { review: 'https://review.test', portal: 'https://portal.test' };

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
    customerName: 'Robin Ashfield',
    customerEmail: `${id}@example.com`,
    status: 'confirmed',
    ...over,
  }) as Registration;

const run = (classes: Class[]) => runClassFollowUps(classes, URLS, NOW);
const emailed = () => mocks.queueMail.mock.calls.map(([m]) => m.to);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.templateExists = true;
  mocks.findClasses.mockResolvedValue([]);
  mocks.findRegistrations.mockResolvedValue([]);
  mocks.findOptedOut.mockResolvedValue(new Set());
  mocks.createLinkToken.mockResolvedValue('tok');
  mocks.queueMail.mockResolvedValue(true);
  mocks.findByClassId.mockResolvedValue([reg('a')]);
});

describe('runClassFollowUps', () => {
  it('emails the day after, with review, sign-up and opt-out links', async () => {
    const result = await run([cls([YESTERDAY])]);
    expect(result.emailsSent).toBe(1);
    expect(mocks.queueMail).toHaveBeenCalledWith({
      to: 'a@example.com',
      templateName: 'class-follow-up',
      sender: 'maple-spruce',
      data: {
        customerName: 'Robin Ashfield',
        className: 'Basket Weaving',
        googleReviewUrl: 'https://review.test',
        optOutUrl: 'https://portal.test/email-opt-out#tok',
        newsletterUrl: expect.stringContaining('mapleandsprucefolkarts.com'),
      },
    });
    expect(mocks.markFollowUpSent).toHaveBeenCalledWith('a', NOW);
  });

  it('leaves out the sign-up link for someone who already opted in', async () => {
    mocks.findByClassId.mockResolvedValue([reg('a', { marketingOptIn: true })]);
    await run([cls([YESTERDAY])]);
    expect(mocks.queueMail.mock.calls[0][0].data).not.toHaveProperty('newsletterUrl');
  });

  it('counts an evening class as yesterday, in Eastern time', async () => {
    expect((await run([cls([LATE_YESTERDAY])])).emailsSent).toBe(1);
  });

  it('waits for the last session of a series', async () => {
    expect((await run([cls([LAST_WEEK, YESTERDAY, TODAY])])).emailsSent).toBe(0);
    expect((await run([cls([YESTERDAY, LAST_WEEK])])).emailsSent).toBe(1);
  });

  it('goes by the hour a private group booked', async () => {
    mocks.findByClassId.mockResolvedValue([
      reg('a', { slotStart: YESTERDAY }),
      reg('b', { slotStart: TODAY }),
    ]);
    await run([cls([YESTERDAY, TODAY], { format: 'privateHours' })]);
    expect(emailed()).toEqual(['a@example.com']);
  });

  it('includes a class staff already marked completed', async () => {
    mocks.findClasses.mockResolvedValue([cls([YESTERDAY], { status: 'completed' })]);
    expect((await run([])).emailsSent).toBe(1);
    expect(mocks.findClasses).toHaveBeenCalledWith({ status: 'completed' });
  });

  it('skips cancelled, refunded, no-show and test registrations', async () => {
    mocks.findByClassId.mockResolvedValue([
      reg('a', { status: 'cancelled' }),
      reg('b', { status: 'refunded' }),
      reg('c', { status: 'no-show' }),
      reg('d', { customerEmail: 'e2e@example.test' }),
    ]);
    expect((await run([cls([YESTERDAY])])).emailsSent).toBe(0);
  });

  it('skips a gift: the buyer was not there', async () => {
    mocks.findByClassId.mockResolvedValue([
      reg('a', { gift: { recipientName: 'Olive', sendTo: 'buyer' } }),
    ]);
    expect((await run([cls([YESTERDAY])])).emailsSent).toBe(0);
  });

  it('skips anyone who opted out', async () => {
    mocks.findOptedOut.mockResolvedValue(new Set(['a@example.com']));
    const result = await run([cls([YESTERDAY])]);
    expect(result).toMatchObject({ emailsSent: 0, skippedOptedOut: 1 });
  });

  it('asks someone once in 90 days, across classes', async () => {
    const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
    mocks.findRegistrations.mockResolvedValue([reg('old', { followUpSentAt: daysAgo(30) })]);
    expect(await run([cls([YESTERDAY])])).toMatchObject({
      emailsSent: 0,
      skippedRecentlyAsked: 1,
    });
    mocks.findRegistrations.mockResolvedValue([reg('old', { followUpSentAt: daysAgo(100) })]);
    expect((await run([cls([YESTERDAY])])).emailsSent).toBe(1);
  });

  it('does not send twice for one registration', async () => {
    mocks.findByClassId.mockResolvedValue([reg('a', { followUpSentAt: LAST_WEEK })]);
    expect((await run([cls([YESTERDAY])])).emailsSent).toBe(0);
  });

  it('marks nobody when the template has not been loaded', async () => {
    mocks.templateExists = false;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect((await run([cls([YESTERDAY])])).emailsSent).toBe(0);
    expect(mocks.markFollowUpSent).not.toHaveBeenCalled();
  });

  it('carries on after one failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.findByClassId.mockResolvedValue([reg('a'), reg('b')]);
    mocks.queueMail.mockRejectedValueOnce(new Error('boom'));
    expect(await run([cls([YESTERDAY])])).toMatchObject({ emailsSent: 1, failed: 1 });
  });
});

/**
 * Integration test for the waitlist follow-up, end to end on the emulator:
 * people join a full class's waitlist, one is told about a cancellation, and
 * the portal then finds them for an open class in the same category, emails
 * the ones ticked once, and stops for anyone who uses the opt-out link.
 *
 * Everyone here is invented.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import {
  ADMIN_USER,
  EMULATOR_CONFIG,
  callFunction,
  clearAuthEmulator,
  clearFirestoreEmulator,
  createTestUser,
  listFirestoreDocs,
  setFirestoreDoc,
  TRIGGER_WAIT_TIMEOUT_MS,
  type TestUser,
} from '@maple/firebase/integration-test-utils';
import type {
  GetWaitlistFollowUpsResponse,
  SendWaitlistFollowUpResponse,
} from '@maple/ts/firebase/api-types';

const DAY = 86_400_000;
const ROBIN = 'robin.ashfield@example.com';
const SAM = 'sam.okafor@example.com';

const klass = (name: string, days: number, slug: string) => ({
  name,
  description: 'Test class',
  categoryId: 'cat-studio',
  sessions: [{ dateTime: new Date(Date.now() + days * DAY).toISOString() }],
  firstSessionAt: new Date(Date.now() + days * DAY).toISOString(),
  durationMinutes: 120,
  capacity: 1,
  priceCents: 12000,
  skillLevel: 'beginner',
  status: 'published',
  webflowSlug: slug,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

const booking = (status: string) => ({
  classId: 'full-class',
  customerEmail: 'jordan.vale@example.com',
  customerName: 'Jordan Vale',
  quantity: 1,
  pricePaidCents: 12720,
  status,
  confirmationNumber: 'MS-FOLLOWUP',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

interface MailDoc {
  to?: string;
  template?: { name?: string; data?: Record<string, unknown> };
}

async function mail(template: string): Promise<MailDoc[]> {
  return (await listFirestoreDocs('mail'))
    .map((d) => d.data as MailDoc)
    .filter((m) => m.template?.name === template);
}

async function call<R>(route: string, data: unknown, idToken?: string) {
  return callFunction<unknown, R>({ functionName: `classWaitlist/${route}`, data, idToken });
}

async function mailerLiteMock(path: string, body: unknown): Promise<void> {
  const res = await fetch(`${EMULATOR_CONFIG.mailerLiteMockServerUrl}/_mock/${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
}

describe('waitlist follow-up', () => {
  let admin: TestUser;

  beforeAll(async () => {
    await clearAuthEmulator();
    admin = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
  });

  beforeEach(async () => {
    await clearFirestoreEmulator();
    await mailerLiteMock('reset', {});
    await setFirestoreDoc('admins', admin.uid, {
      userId: admin.uid,
      email: admin.email,
    });
    await setFirestoreDoc('classCategories', 'cat-studio', {
      name: 'Studio Series',
      order: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    await setFirestoreDoc('email-templates', 'waitlist-follow-up', { subject: 's', html: 'h' });
    await setFirestoreDoc('classes', 'full-class', klass('December Studio', 7, 'december-studio'));
    await setFirestoreDoc('registrations', 'reg-1', booking('confirmed'));
    for (const email of [ROBIN, SAM]) {
      const res = await callFunction({
        functionName: 'addToClassWaitlist',
        data: { classId: 'full-class', email },
      });
      expect(res.status).toBe(200);
    }
  });

  const list = async () => {
    const res = await call<GetWaitlistFollowUpsResponse>('getWaitlistFollowUps', {}, admin.idToken);
    expect(res.status, JSON.stringify(res.raw)).toBe(200);
    return res.data?.followUps ?? [];
  };

  it('keeps interest after a cancellation, emails each person once, and honours the opt-out', async () => {
    // Nothing else is open in the category yet.
    expect(await list()).toEqual([]);

    // A cancellation emails both people. Their signups survive it.
    await setFirestoreDoc('registrations', 'reg-1', booking('cancelled'));
    const deadline = Date.now() + TRIGGER_WAIT_TIMEOUT_MS;
    const notified = async () =>
      (await listFirestoreDocs('classes/full-class/waitlist')).filter((d) => d.data['notifiedAt'])
        .length;
    while ((await notified()) < 2 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 250));
    }
    expect(await notified()).toBe(2);
    expect(await mail('class-spot-available')).toHaveLength(2);

    // Katie adds January.
    await setFirestoreDoc('classes', 'january', klass('January Studio', 30, 'january-studio'));
    const [followUp] = await list();
    expect(followUp.people.map((p) => p.email).sort()).toEqual([ROBIN, SAM]);
    expect(followUp.openClasses.map((o) => o.name)).toContain('January Studio');
    // The class they waited for is not offered back.
    expect(followUp.people[0].offers.map((o) => o.name)).toEqual(['January Studio']);

    // Two sends at once: Robin is emailed once.
    const sends = await Promise.all(
      [1, 2].map(() =>
        call<SendWaitlistFollowUpResponse>(
          'sendWaitlistFollowUp',
          { categoryId: 'cat-studio', emails: [ROBIN] },
          admin.idToken
        )
      )
    );
    expect(sends.map((s) => s.status)).toEqual([200, 200]);
    expect(sends.reduce((n, s) => n + (s.data?.sent ?? 0), 0)).toBe(1);
    const sent = await mail('waitlist-follow-up');
    expect(sent.map((m) => m.to)).toEqual([ROBIN]);
    expect((await list())[0].people.map((p) => p.email)).toEqual([SAM]);

    // Robin opts out, then waitlists again: no longer listed.
    const token = String(sent[0].template?.data?.['optOutUrl']).split('#')[1];
    expect((await call('optOutOfWaitlistEmails', { token })).status).toBe(200);
    expect((await call('optOutOfWaitlistEmails', { token: 'made-up' })).status).toBe(400);
    await callFunction({
      functionName: 'addToClassWaitlist',
      data: { classId: 'full-class', email: ROBIN },
    });
    expect((await list())[0].people.map((p) => p.email)).toEqual([SAM]);
  });

  it('leaves out newsletter unsubscribes, and sends nothing when it cannot check', async () => {
    await setFirestoreDoc('classes', 'january', klass('January Studio', 30, 'january-studio'));
    const send = () =>
      call<SendWaitlistFollowUpResponse>(
        'sendWaitlistFollowUp',
        { categoryId: 'cat-studio', emails: [ROBIN, SAM] },
        admin.idToken
      );

    // MailerLite down: the page still lists people, the send refuses.
    await mailerLiteMock('failure-status', { status: 500 });
    expect((await list())[0].people).toHaveLength(2);
    expect((await send()).status).toBe(400);
    expect(await mail('waitlist-follow-up')).toEqual([]);

    // Back up, and Robin has unsubscribed from the newsletter.
    await mailerLiteMock('failure-status', {});
    await mailerLiteMock('subscribers', [
      { email: ROBIN, status: 'unsubscribed' },
      { email: SAM, status: 'active' },
    ]);
    expect((await list())[0].people.map((p) => p.email)).toEqual([SAM]);
    expect((await send()).data).toEqual({ sent: 1, skipped: 1, failed: 0 });
    expect((await mail('waitlist-follow-up')).map((m) => m.to)).toEqual([SAM]);
  });
});

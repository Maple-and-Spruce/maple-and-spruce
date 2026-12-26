/**
 * Integration test for the website's email sign-up and news list, on the
 * emulator with the MailerLite and Meta mock servers.
 *
 * Everyone here is invented.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  EMULATOR_CONFIG,
  callFunction,
  clearFirestoreEmulator,
} from '@maple/firebase/integration-test-utils';
import type {
  GetRecentNewsResponse,
  JoinNewsletterResponse,
} from '@maple/ts/firebase/api-types';

const ML = EMULATOR_CONFIG.mailerLiteMockServerUrl;
const META = EMULATOR_CONFIG.metaCapiMockServerUrl;

const call = <R>(route: string, data: unknown) =>
  callFunction<unknown, R>({ functionName: `newsletter/${route}`, data });

async function control(base: string, path: string, body: unknown = {}) {
  const res = await fetch(`${base}/_mock/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`mock ${path}: ${res.status}`);
}

async function signups(): Promise<Array<{ body: { email?: string } }>> {
  const res = await fetch(`${ML}/_mock/requests`);
  const { requests } = (await res.json()) as {
    requests: Array<{ method: string; path: string; body: { email?: string } }>;
  };
  return requests.filter((r) => r.method === 'POST' && r.path === '/api/subscribers');
}

const campaign = (subject: string, started_at: string, filter: unknown[] = []) => ({
  status: 'sent',
  type: 'regular',
  filter,
  started_at,
  emails: [{ subject, preview_url: 'https://preview.mailerlite.io/preview/1/emails/2' }],
});

describe('newsletter', () => {
  beforeAll(async () => {
    await clearFirestoreEmulator();
  });
  beforeEach(async () => {
    await clearFirestoreEmulator();
    await control(ML, 'reset');
    await control(META, 'reset');
  });

  it('adds a visitor to the list and reports one matching lead to Meta', async () => {
    const res = await call<JoinNewsletterResponse>('joinNewsletter', {
      email: 'Robin.Ashfield@example.com',
    });
    expect(res.status).toBe(200);
    expect((await signups()).map((r) => r.body.email)).toEqual([
      'robin.ashfield@example.com',
    ]);
    const meta = (await (await fetch(`${META}/_mock/requests`)).json()) as {
      requests: Array<{ body?: { data?: Array<{ event_name: string; event_id?: string }> } }>;
    };
    const leads = meta.requests.flatMap((r) => r.body?.data ?? []);
    expect(leads).toEqual([
      expect.objectContaining({ event_name: 'Lead', event_id: res.data?.eventId }),
    ]);
  });

  it('answers the same for a new person, a known one and one who had left', async () => {
    await control(ML, 'subscribers', [
      { email: 'known@example.com', status: 'active' },
      { email: 'left@example.com', status: 'unsubscribed' },
    ]);
    for (const email of ['new@example.com', 'known@example.com', 'left@example.com']) {
      const res = await call<JoinNewsletterResponse>('joinNewsletter', { email });
      expect(res.status, email).toBe(200);
      expect(Object.keys(res.data ?? {}).sort()).toEqual(['eventId', 'ok']);
    }
  });

  it('refuses a bad address and drops a bot, without calling MailerLite', async () => {
    expect((await call('joinNewsletter', { email: 'robin' })).status).toBe(400);
    expect(
      (await call('joinNewsletter', { email: 'bot@example.com', website: 'x' })).status,
    ).toBe(200);
    expect(await signups()).toEqual([]);
  });

  it('tells the visitor when MailerLite is down, so nobody thinks they joined', async () => {
    await control(ML, 'failure-status', { status: 500 });
    const res = await call('joinNewsletter', { email: 'robin@example.com' });
    // The page falls back to the Tally form on a 503, not on a 400.
    expect(res.status).toBe(503);
  });

  it('stops one address being signed up over and over', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      statuses.push((await call('joinNewsletter', { email: 'sam@example.com' })).status);
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
  });

  it('lists newsletters sent to everyone, newest first', async () => {
    await control(ML, 'campaigns', [
      campaign('Fall classes', '2026-10-01 12:00:00'),
      campaign('Attendees only', '2026-12-20 12:00:00', [[{ operator: 'in_any' }]]),
      campaign('Winter classes', '2026-12-01 12:00:00'),
    ]);
    const res = await call<GetRecentNewsResponse>('getRecentNews', {});
    expect(res.status).toBe(200);
    expect(res.data?.items.map((i) => i.title)).toEqual(['Winter classes', 'Fall classes']);
  });
});

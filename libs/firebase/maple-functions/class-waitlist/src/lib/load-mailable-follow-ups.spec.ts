import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({ load: vi.fn(), find: vi.fn(), optOut: vi.fn() }));
vi.mock('./load-waitlist-follow-ups', () => ({ loadWaitlistFollowUps: mocks.load }));
vi.mock('@maple/firebase/mailerlite', () => ({ findUnmailableEmails: mocks.find }));
vi.mock('@maple/firebase/database', () => ({
  EmailOptOutRepository: { optOut: mocks.optOut },
}));
vi.mock('@maple/firebase/functions', () => ({
  throwFailedPrecondition: (m: string) => {
    throw new Error(m);
  },
}));

import { loadMailableFollowUps } from './load-mailable-follow-ups';

const ML = { baseUrl: 'https://ml.test', apiKey: 'k' };
const both = [{ people: [{ email: 'Robin@example.com' }, { email: 'sam@example.com' }] }];
const samOnly = [{ people: [{ email: 'sam@example.com' }] }];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.load.mockResolvedValue(both);
  mocks.find.mockResolvedValue(new Set());
});

describe('loadMailableFollowUps', () => {
  it('records a newsletter unsubscribe as our opt-out, then rebuilds the list', async () => {
    mocks.load.mockResolvedValueOnce(both).mockResolvedValueOnce(samOnly);
    // Unsubscribed people who are on no waitlist are not copied.
    mocks.find.mockResolvedValue(new Set(['robin@example.com', 'other@example.com']));
    expect(await loadMailableFollowUps(ML, { requireMailerLite: true })).toBe(samOnly);
    expect(mocks.optOut).toHaveBeenCalledWith(['robin@example.com'], 'mailerlite');
  });

  it('writes nothing when nobody listed has unsubscribed', async () => {
    expect(await loadMailableFollowUps(ML, { requireMailerLite: true })).toBe(both);
    expect(mocks.optOut).not.toHaveBeenCalled();
  });

  it('does not call MailerLite when nobody is listed', async () => {
    mocks.load.mockResolvedValue([]);
    await loadMailableFollowUps(ML, { requireMailerLite: true });
    expect(mocks.find).not.toHaveBeenCalled();
  });

  it('refuses a send but still shows the page when MailerLite is down', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.find.mockRejectedValue(new Error('down'));
    await expect(loadMailableFollowUps(ML, { requireMailerLite: true })).rejects.toThrow(
      'nothing was sent'
    );
    expect(await loadMailableFollowUps(ML, { requireMailerLite: false })).toBe(both);
  });
});

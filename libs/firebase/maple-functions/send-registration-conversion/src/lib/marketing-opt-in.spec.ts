import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ subscribe: vi.fn() }));
vi.mock('@maple/firebase/functions', () => ({
  isE2ETestEmail: (email: string) => email.endsWith('.test'),
}));
vi.mock('@maple/firebase/mailerlite', () => ({
  subscribe: mocks.subscribe,
  MailerLiteError: class extends Error {
    constructor(readonly status: number) {
      super(`MailerLite ${status}`);
    }
  },
}));

import { MailerLiteError } from '@maple/firebase/mailerlite';
import { subscribeIfOptedIn } from './marketing-opt-in';

const connection = { baseUrl: 'https://ml.test', apiKey: 'k' };
const pending = {
  customerEmail: 'robin@example.com',
  status: 'pending',
  marketingOptIn: true,
};
const confirmed = { ...pending, status: 'confirmed' };

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

describe('subscribeIfOptedIn', () => {
  it('adds the buyer to the group, without undoing an unsubscribe', async () => {
    expect(await subscribeIfOptedIn(pending, confirmed, 'g1', connection)).toBe(true);
    expect(mocks.subscribe).toHaveBeenCalledWith(connection, {
      email: 'robin@example.com',
      groupId: 'g1',
      resubscribe: false,
    });
  });

  it.each([
    ['not ticked', pending, { ...confirmed, marketingOptIn: false }],
    ['never asked', pending, { ...confirmed, marketingOptIn: undefined }],
    ['still pending', undefined, pending],
    ['already confirmed', confirmed, confirmed],
    ['moved from another class', undefined, { ...confirmed, movedFromRegistrationId: 'r0' }],
    ['a test address', pending, { ...confirmed, customerEmail: 'a@example.test' }],
    ['deleted', confirmed, undefined],
  ])('does nothing when %s', async (_name, before, after) => {
    expect(await subscribeIfOptedIn(before, after, 'g1', connection)).toBe(false);
    expect(mocks.subscribe).not.toHaveBeenCalled();
  });

  it('is off without a group (dev)', async () => {
    expect(await subscribeIfOptedIn(pending, confirmed, '', connection)).toBe(false);
    expect(mocks.subscribe).not.toHaveBeenCalled();
  });

  it('never throws, and never logs the address', async () => {
    for (const err of [new MailerLiteError(422, ''), new MailerLiteError(500, ''), new Error('net')]) {
      mocks.subscribe.mockRejectedValueOnce(err);
      expect(await subscribeIfOptedIn(pending, confirmed, 'g1', connection)).toBe(false);
    }
    const logged = JSON.stringify([
      vi.mocked(console.error).mock.calls,
      vi.mocked(console.log).mock.calls,
    ]);
    expect(logged).not.toContain('robin');
  });
});

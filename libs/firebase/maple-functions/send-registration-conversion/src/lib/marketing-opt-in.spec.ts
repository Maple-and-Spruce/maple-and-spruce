import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  subscribe: vi.fn(),
  setResult: vi.fn(),
}));
vi.mock('@maple/firebase/database', () => ({
  RegistrationRepository: { setMarketingOptInResult: mocks.setResult },
}));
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
import { subscribeIfOptedIn, syncMarketingOptIn } from './marketing-opt-in';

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
    await subscribeIfOptedIn('r1', pending, confirmed, 'g1', connection);
    expect(mocks.subscribe).toHaveBeenCalledWith(connection, {
      email: 'robin@example.com',
      groupId: 'g1',
      resubscribe: false,
    });
    expect(mocks.setResult).toHaveBeenCalledWith('r1', 'added');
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
    await subscribeIfOptedIn('r1', before, after, 'g1', connection);
    expect(mocks.subscribe).not.toHaveBeenCalled();
  });

  it('is off without a group (dev)', async () => {
    await subscribeIfOptedIn('r1', pending, confirmed, '', connection);
    expect(mocks.subscribe).not.toHaveBeenCalled();
  });
});

describe('syncMarketingOptIn', () => {
  const sync = () => syncMarketingOptIn('r1', 'robin@example.com', 'g1', connection);

  it('saves a refusal, so an unsubscribed person is not tried again', async () => {
    mocks.subscribe.mockRejectedValue(new MailerLiteError(422, ''));
    expect(await sync()).toBe('refused');
    expect(mocks.setResult).toHaveBeenCalledWith('r1', 'refused');
  });

  it('saves nothing when MailerLite is down, and never logs the address', async () => {
    for (const err of [new MailerLiteError(500, ''), new Error('net')]) {
      mocks.subscribe.mockRejectedValueOnce(err);
      expect(await sync()).toBe('failed');
    }
    expect(mocks.setResult).not.toHaveBeenCalled();
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('robin');
  });

  it('does not throw when the answer cannot be saved', async () => {
    mocks.setResult.mockRejectedValue(new Error('firestore'));
    expect(await sync()).toBe('failed');
  });
});

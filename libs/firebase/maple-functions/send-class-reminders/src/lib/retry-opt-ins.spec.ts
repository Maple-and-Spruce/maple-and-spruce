import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findCreatedSince: vi.fn(),
  sync: vi.fn(),
  groupId: 'g1',
}));
vi.mock('firebase-functions/params', () => ({
  defineSecret: () => ({ value: () => 'key' }),
  defineString: (name: string) => ({
    value: () => (name === 'MAILERLITE_ATTENDEES_GROUP_ID' ? mocks.groupId : 'https://ml.test'),
  }),
}));
vi.mock('@maple/firebase/database', () => ({
  RegistrationRepository: { findCreatedSince: mocks.findCreatedSince },
}));
vi.mock('@maple/firebase/functions', () => ({
  isE2ETestEmail: (email: string) => email.endsWith('.test'),
}));
vi.mock('@maple/firebase/maple-functions/send-registration-conversion', () => ({
  syncMarketingOptIn: mocks.sync,
}));

import { retryMissedOptIns } from './retry-opt-ins';

const NOW = new Date('2030-06-16T12:00:00.000Z');
const reg = (id: string, over = {}) => ({
  id,
  customerEmail: `${id}@example.com`,
  status: 'confirmed',
  marketingOptIn: true,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
  mocks.groupId = 'g1';
  mocks.sync.mockResolvedValue('added');
});

describe('retryMissedOptIns', () => {
  it('retries only confirmed opt-ins that never got an answer', async () => {
    mocks.findCreatedSince.mockResolvedValue([
      reg('missed'),
      reg('added', { marketingOptInResult: 'added' }),
      reg('refused', { marketingOptInResult: 'refused' }),
      reg('no', { marketingOptIn: false }),
      reg('old-form', { marketingOptIn: undefined }),
      reg('unpaid', { status: 'pending' }),
      reg('cancelled', { status: 'cancelled' }),
      reg('e2e', { customerEmail: 'e2e@example.test' }),
    ]);
    expect(await retryMissedOptIns(NOW)).toEqual({ added: 1, refused: 0, failed: 0 });
    expect(mocks.sync).toHaveBeenCalledExactlyOnceWith('missed', 'missed@example.com', 'g1', {
      baseUrl: 'https://ml.test',
      apiKey: 'key',
    });
    expect(mocks.findCreatedSince).toHaveBeenCalledWith(new Date('2030-05-17T12:00:00.000Z'));
  });

  it('stops after three failures instead of waiting on every one', async () => {
    mocks.findCreatedSince.mockResolvedValue(['a', 'b', 'c', 'd', 'e'].map((id) => reg(id)));
    mocks.sync.mockResolvedValue('failed');
    expect((await retryMissedOptIns(NOW)).failed).toBe(3);
    expect(mocks.sync).toHaveBeenCalledTimes(3);
  });

  it('does nothing without a group (dev)', async () => {
    mocks.groupId = '';
    await retryMissedOptIns(NOW);
    expect(mocks.findCreatedSince).not.toHaveBeenCalled();
  });
});

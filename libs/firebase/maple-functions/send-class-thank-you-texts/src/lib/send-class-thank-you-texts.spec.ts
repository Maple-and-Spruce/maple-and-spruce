import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  onSchedule: vi.fn((_options: unknown, handler: () => Promise<void>) => handler),
  enabled: vi.fn(),
  findAll: vi.fn(),
  runClassTexts: vi.fn(),
}));

vi.mock('firebase-admin/app', () => ({
  getApps: () => [{}],
  initializeApp: vi.fn(),
}));
vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: mocks.onSchedule,
}));
vi.mock('@maple/firebase/database', () => ({
  ClassRepository: { findAll: mocks.findAll },
}));
vi.mock('@maple/firebase/maple-functions/send-class-reminders', () => ({
  classTextsEnabled: mocks.enabled,
  googleReviewUrl: { value: () => 'https://review.test' },
  runClassTexts: mocks.runClassTexts,
  twilioApiKeySecret: {},
}));

import { sendClassThankYouTexts } from './send-class-thank-you-texts';

const run = sendClassThankYouTexts as unknown as () => Promise<void>;

beforeEach(() => {
  mocks.enabled.mockReset();
  mocks.findAll.mockReset().mockResolvedValue([]);
  mocks.runClassTexts.mockReset().mockResolvedValue({});
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

describe('sendClassThankYouTexts', () => {
  it('reads nothing while texts are off', async () => {
    mocks.enabled.mockReturnValue(false);
    await run();
    expect(mocks.findAll).not.toHaveBeenCalled();
    expect(mocks.runClassTexts).not.toHaveBeenCalled();
  });

  it('sends only thank-yous', async () => {
    mocks.enabled.mockReturnValue(true);
    await run();
    expect(mocks.runClassTexts).toHaveBeenCalledWith(
      [],
      'https://review.test',
      expect.any(Date),
      ['review']
    );
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  run: vi.fn(),
  config: undefined as unknown as Record<string, unknown>,
}));

vi.mock('@maple/firebase/maple-functions/poll-etsy-orders', () => ({
  runPollEtsyOrders: mocks.run,
  ETSY_SECRET_NAMES: ['ETSY_API_KEY', 'ETSY_SHARED_SECRET'],
  ETSY_STRING_NAMES: ['ETSY_REDIRECT_URI'],
}));

vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: vi.fn((config, handler) => {
    mocks.config = config;
    return handler;
  }),
}));

vi.mock('firebase-functions/params', () => ({
  defineSecret: vi.fn((name: string) => ({ name, value: () => `mock-${name}` })),
  defineString: vi.fn((name: string) => ({ name, value: () => `mock-${name}` })),
}));

import { pollEtsyOrdersScheduled } from './poll-etsy-orders-scheduled';

const handler = pollEtsyOrdersScheduled as unknown as () => Promise<void>;

describe('pollEtsyOrdersScheduled', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('runs every 15 minutes in us-east4 with the Etsy secrets', () => {
    expect(mocks.config).toMatchObject({
      schedule: 'every 15 minutes',
      region: 'us-east4',
    });
    expect(mocks.config['secrets']).toHaveLength(2);
  });

  it('runs the shared poll with the resolved secrets and strings', async () => {
    mocks.run.mockResolvedValue({ processed: 1, skipped: 0, errors: [] });

    await handler();

    expect(mocks.run).toHaveBeenCalledWith(
      { ETSY_API_KEY: 'mock-ETSY_API_KEY', ETSY_SHARED_SECRET: 'mock-ETSY_SHARED_SECRET' },
      { ETSY_REDIRECT_URI: 'mock-ETSY_REDIRECT_URI' }
    );
  });

  it('completes (no retry storm) when some receipts failed', async () => {
    mocks.run.mockResolvedValue({ processed: 0, skipped: 0, errors: ['Receipt 1, tx 2: boom'] });
    await expect(handler()).resolves.toBeUndefined();
  });
});

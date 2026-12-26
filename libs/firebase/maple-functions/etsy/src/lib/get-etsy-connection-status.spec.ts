import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Tests for get-etsy-connection-status
 */

const mocks = vi.hoisted(() => {
  return {
    getTokens: vi.fn(),
  };
});

vi.mock('@maple/firebase/database', () => ({
  FirestoreTokenStorage: {
    getTokens: mocks.getTokens,
    saveTokens: vi.fn(),
  },
}));

import { getEtsyConnectionStatus } from './get-etsy-connection-status';

const handler = getEtsyConnectionStatus as unknown as (
  ...args: unknown[]
) => Promise<unknown>;

describe('getEtsyConnectionStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns not connected when no tokens exist', async () => {
    mocks.getTokens.mockResolvedValue(null);

    const result = await handler({}, { uid: 'admin-1' }, {}, {});

    expect(result).toEqual({
      connected: false,
      tokenValid: false,
    });
  });

  it('returns connected with valid token', async () => {
    mocks.getTokens.mockResolvedValue({
      accessToken: '99999.token',
      refreshToken: '99999.refresh',
      expiresAt: Date.now() + 3600000,
      shopId: 'shop-123',
      userId: '99999',
    });

    const result = await handler({}, { uid: 'admin-1' }, {}, {});

    expect(result).toMatchObject({
      connected: true,
      tokenValid: true,
      shopId: 'shop-123',
      userId: '99999',
    });
  });

  it('returns connected but expired when token has lapsed', async () => {
    mocks.getTokens.mockResolvedValue({
      accessToken: '99999.token',
      refreshToken: '99999.refresh',
      expiresAt: Date.now() - 1000,
      shopId: 'shop-123',
      userId: '99999',
    });

    const result = await handler({}, { uid: 'admin-1' }, {}, {});

    expect(result).toMatchObject({
      connected: true,
      tokenValid: false,
      shopId: 'shop-123',
    });
  });
});

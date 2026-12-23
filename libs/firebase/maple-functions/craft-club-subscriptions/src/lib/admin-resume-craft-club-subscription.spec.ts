import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  update: vi.fn(),
  resume: vi.fn(),
}));

vi.mock('@maple/firebase/functions', () => {
  class HttpsError extends Error {
    constructor(public code: string, m: string) {
      super(m);
    }
  }
  return {
    throwInvalidArgument: (m: string) => {
      throw new HttpsError('invalid-argument', m);
    },
    throwNotFound: (e: string, id: string) => {
      throw new HttpsError('not-found', `${e} ${id} not found`);
    },
    throwFailedPrecondition: (m: string) => {
      throw new HttpsError('failed-precondition', m);
    },
  };
});

vi.mock('@maple/firebase/square', () => ({
  SQUARE_SECRET_NAMES: ['SQUARE_ACCESS_TOKEN'],
  SQUARE_STRING_NAMES: ['SQUARE_ENV', 'SQUARE_LOCATION_ID', 'SALES_TAX_RATE'],
  Square: class {
    subscriptionsService = { resume: mocks.resume };
  },
}));

vi.mock('@maple/firebase/database', () => ({
  CraftClubMemberRepository: {
    findById: mocks.findById,
    update: mocks.update,
  },
}));

import { adminResumeCraftClubSubscription } from './admin-resume-craft-club-subscription';

type Handler = (...args: unknown[]) => Promise<unknown>;
const handler = adminResumeCraftClubSubscription as unknown as Handler;

const run = (data: unknown) =>
  handler(data, {}, { SQUARE_ACCESS_TOKEN: 't' }, {});

describe('adminResumeCraftClubSubscription', () => {
  beforeEach(() => vi.clearAllMocks());

  it('resumes the subscription and marks the member active', async () => {
    mocks.findById.mockResolvedValue({
      id: 'm1',
      status: 'paused',
      squareSubscriptionId: 'sub-1',
    });
    mocks.update.mockImplementation(async (i) => ({ status: i.status }));

    const result = (await run({ id: 'm1' })) as { member: { status: string } };

    expect(mocks.resume).toHaveBeenCalledWith('sub-1');
    expect(mocks.update).toHaveBeenCalledWith({ id: 'm1', status: 'active' });
    expect(result.member.status).toBe('active');
  });

  it('rejects a member with no subscription', async () => {
    mocks.findById.mockResolvedValue({ id: 'm1', status: 'approved' });
    await expect(run({ id: 'm1' })).rejects.toThrow(/no subscription to resume/);
  });
});

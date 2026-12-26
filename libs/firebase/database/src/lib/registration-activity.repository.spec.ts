import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ set: vi.fn(), get: vi.fn(), path: [] as string[] }));

vi.mock('./utilities/database.config', () => {
  const collection = (name: string) => {
    mocks.path.push(name);
    return { doc, get: mocks.get };
  };
  const doc = (id?: string) => {
    if (id) mocks.path.push(id);
    return { collection, set: mocks.set };
  };
  return { db: { collection }, toDate: (v: unknown) => new Date(v as string) };
});

import { RegistrationActivityRepository } from './registration-activity.repository';

const at = new Date('2026-12-01T15:00:00Z');

describe('RegistrationActivityRepository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.path.length = 0;
    mocks.set.mockResolvedValue(undefined);
  });

  it('adds under the registration', async () => {
    await RegistrationActivityRepository.add('reg-1', { type: 'cancelled', at });
    expect(mocks.path).toEqual(['registrations', 'reg-1', 'activity']);
    expect(mocks.set).toHaveBeenCalledWith({ type: 'cancelled', at });
  });

  it('record does not fail the caller when the write does', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.set.mockRejectedValue(new Error('down'));
    await expect(
      RegistrationActivityRepository.record('reg-1', { type: 'cancelled', at })
    ).resolves.toBeUndefined();
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('reads every field back, newest first', async () => {
    const entry = {
      type: 'refunded',
      actorUid: 'u',
      actorEmail: 'staff@example.com',
      byCustomer: true,
      fromStatus: 'cancelled',
      toStatus: 'refunded',
      amountCents: 6360,
      squareRefundIds: ['rf-1'],
      error: 'none',
    };
    mocks.get.mockResolvedValue({
      docs: [
        { exists: true, id: 'old', data: () => ({ type: 'cancelled', at: '2026-11-30T00:00:00Z' }) },
        { exists: true, id: 'new', data: () => ({ ...entry, at: at.toISOString() }) },
        { exists: false, id: 'gone' },
      ],
    });
    const result = await RegistrationActivityRepository.findByRegistrationId('reg-1');
    expect(result.map((a) => a.id)).toEqual(['new', 'old']);
    expect(result[0]).toEqual({ id: 'new', at, ...entry });
  });
});

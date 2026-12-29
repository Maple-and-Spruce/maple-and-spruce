import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ findFrom: vi.fn(), set: vi.fn() }));

vi.mock('@maple/firebase/database', () => ({
  ClassMonthPlanRepository: { findFrom: mocks.findFrom, set: mocks.set },
}));

import { getClassMonthPlans, setClassMonthPlan } from './class-month-plans';

describe('class month plans', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("reads from the studio's current month, not the server's", async () => {
    // 9 PM on New Year's Eve in Morgantown is already January in UTC.
    vi.setSystemTime(new Date('2027-01-01T02:00:00Z'));
    mocks.findFrom.mockResolvedValue([]);
    expect(await getClassMonthPlans()).toEqual({ plans: [] });
    expect(mocks.findFrom).toHaveBeenCalledWith('2026-12');
  });

  it('stores the answer and who gave it', async () => {
    mocks.set.mockImplementation(async (p) => p);
    await setClassMonthPlan({ month: '2027-02', quietUntil: '2027-01-11' }, { uid: 'uid-1' });
    expect(mocks.set).toHaveBeenCalledWith({
      month: '2027-02',
      quietUntil: '2027-01-11',
      settled: undefined,
      updatedByUid: 'uid-1',
    });
  });
});

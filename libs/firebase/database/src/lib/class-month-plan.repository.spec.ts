import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ set: vi.fn(), get: vi.fn(), doc: vi.fn(), where: vi.fn() }));

vi.mock('./utilities/database.config', () => ({
  db: {
    collection: () => ({
      doc: (id: string) => {
        mocks.doc(id);
        return { set: mocks.set };
      },
      where: (...args: unknown[]) => {
        mocks.where(...args);
        return { get: mocks.get };
      },
    }),
  },
  toDate: (value: unknown): Date =>
    value instanceof Date ? value : new Date(value as string),
}));

import { ClassMonthPlanRepository } from './class-month-plan.repository';

describe('ClassMonthPlanRepository', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reads plans from a month on, every field', async () => {
    const updatedAt = '2026-12-29T15:00:00.000Z';
    const data = { month: '2027-02', quietUntil: '2027-01-11', settled: null, updatedAt, updatedByUid: 'uid-1' };
    mocks.get.mockResolvedValue({ docs: [{ exists: true, data: () => data }] });
    expect(await ClassMonthPlanRepository.findFrom('2026-12')).toEqual([
      {
        month: '2027-02',
        quietUntil: '2027-01-11',
        settled: undefined,
        updatedAt: new Date(updatedAt),
        updatedByUid: 'uid-1',
      },
    ]);
    expect(mocks.where).toHaveBeenCalledWith('month', '>=', '2026-12');
  });

  it('replaces the whole answer, so "enough" drops an earlier day', async () => {
    await ClassMonthPlanRepository.set({ month: '2027-02', settled: true });
    expect(mocks.doc).toHaveBeenCalledWith('2027-02');
    expect(mocks.set).toHaveBeenCalledWith({
      month: '2027-02',
      quietUntil: null,
      settled: true,
      updatedAt: expect.any(Date),
      updatedByUid: null,
    });
  });
});

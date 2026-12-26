import { beforeEach, describe, expect, it, vi } from 'vitest';

type Doc = Record<string, unknown>;
const state = vi.hoisted(() => ({ docs: new Map<string, Record<string, unknown>>(), next: 0 }));

vi.mock('./utilities/database.config', () => {
  const snap = (id: string) => ({
    id,
    exists: state.docs.has(id),
    data: () => state.docs.get(id),
  });
  const ref = (id: string) => ({
    id,
    get: async () => snap(id),
    create: async (data: Doc) => void state.docs.set(id, data),
    update: async (data: Doc) => void state.docs.set(id, { ...state.docs.get(id), ...data }),
  });
  const matches = (value: unknown, op: string, wanted: unknown) =>
    op === '>='
      ? String(value) >= String(wanted)
      : op === 'in'
        ? (wanted as unknown[]).includes(value)
        : value === wanted;
  const collection = () => ({
    doc: (id = `new-${++state.next}`) => ref(id),
    where: (field: string, op: string, wanted: unknown) => ({
      get: async () => ({
        docs: [...state.docs]
          .filter(([, data]) => matches(data[field], op, wanted))
          .map(([id]) => snap(id)),
      }),
    }),
  });
  const tx = {
    get: async (r: { id: string }) => snap(r.id),
    update: (r: { id: string }, data: Doc) =>
      void state.docs.set(r.id, { ...state.docs.get(r.id), ...data }),
    delete: (r: { id: string }) => void state.docs.delete(r.id),
  };
  return {
    getDb: () => ({ collection, runTransaction: (fn: (t: typeof tx) => unknown) => fn(tx) }),
    toDate: (v: Date) => v,
  };
});

import { WorkShiftRepository } from './work-shift.repository';

const input = {
  date: '2026-12-12',
  startTime: '12:00',
  endTime: '14:30',
  kind: 'handyman' as const,
  note: ' Hung shelves ',
};
const pay = { teamMemberId: 'TM1', rateCents: { shop: 1100, handyman: 1700 } };

describe('WorkShiftRepository', () => {
  beforeEach(() => state.docs.clear());

  it('creates a waiting shift and reads it back', async () => {
    expect(await WorkShiftRepository.create(input)).toMatchObject({
      ...input,
      note: 'Hung shelves',
      status: 'pending',
      createdAt: expect.any(Date),
      hourlyRateCents: undefined,
    });
  });

  it('lists recent shifts and older ones still waiting, once each', async () => {
    const recent = await WorkShiftRepository.create(input);
    const waiting = await WorkShiftRepository.create({ ...input, date: '2026-10-01' });
    const done = await WorkShiftRepository.create({ ...input, date: '2026-10-02' });
    state.docs.set(done.id, { ...state.docs.get(done.id), status: 'approved' });

    const ids = (await WorkShiftRepository.findSince('2026-12-01')).map((s) => s.id);
    expect(ids.sort()).toEqual([recent.id, waiting.id].sort());
    expect(await WorkShiftRepository.findByDate('2026-10-02')).toHaveLength(1);
  });

  it('approves: locks with the pay, then keeps the timecard', async () => {
    const shift = await WorkShiftRepository.create(input);
    const started = await WorkShiftRepository.startApproval(shift.id, shift.updatedAt, pay);
    expect(started).toMatchObject({
      ok: true,
      shift: { status: 'approving', teamMemberId: 'TM1', hourlyRateCents: 1700 },
    });
    expect(await WorkShiftRepository.update(shift.id, input)).toEqual({ ok: false, reason: 'locked' });
    expect(await WorkShiftRepository.delete(shift.id)).toBe('locked');

    expect(await WorkShiftRepository.finishApproval(shift.id, 'TC1', 'admin')).toMatchObject({
      status: 'approved',
      squareTimecardId: 'TC1',
      approvedByUid: 'admin',
      approvedAt: expect.any(Date),
    });
    expect(await WorkShiftRepository.startApproval(shift.id, shift.updatedAt, pay)).toEqual({
      ok: false,
      reason: 'locked',
    });
  });

  it('retries with the pay it started with, even if rates changed since', async () => {
    const shift = await WorkShiftRepository.create(input);
    await WorkShiftRepository.startApproval(shift.id, shift.updatedAt, pay);
    expect(
      await WorkShiftRepository.startApproval(shift.id, shift.updatedAt, {
        teamMemberId: 'TM2',
        rateCents: { shop: 1, handyman: 1 },
      })
    ).toMatchObject({ ok: true, shift: { teamMemberId: 'TM1', hourlyRateCents: 1700 } });
  });

  it('will not approve a kind of work with no rate, and leaves it waiting', async () => {
    const shift = await WorkShiftRepository.create({ ...input, kind: 'lessons' });
    expect(await WorkShiftRepository.startApproval(shift.id, shift.updatedAt, pay)).toEqual({
      ok: false,
      reason: 'no-rate',
    });
    expect(await WorkShiftRepository.update(shift.id, input)).toMatchObject({ ok: true });
  });

  it('will not approve hours the admin has not seen', async () => {
    const shift = await WorkShiftRepository.create(input);
    expect(await WorkShiftRepository.startApproval(shift.id, new Date(0), pay)).toEqual({
      ok: false,
      reason: 'changed',
    });
  });

  it('unlocks a refused shift so it can be fixed or deleted', async () => {
    const shift = await WorkShiftRepository.create(input);
    await WorkShiftRepository.startApproval(shift.id, shift.updatedAt, pay);
    await WorkShiftRepository.cancelApproval(shift.id);
    expect(await WorkShiftRepository.update(shift.id, { ...input, endTime: '15:00' })).toMatchObject({
      ok: true,
      shift: { endTime: '15:00', status: 'pending' },
    });
    expect(await WorkShiftRepository.delete(shift.id)).toBeUndefined();
    expect(await WorkShiftRepository.delete(shift.id)).toBe('not-found');
    expect(await WorkShiftRepository.update(shift.id, input)).toMatchObject({ reason: 'not-found' });
    expect(
      await WorkShiftRepository.startApproval(shift.id, shift.updatedAt, pay)
    ).toMatchObject({ reason: 'not-found' });
  });
});

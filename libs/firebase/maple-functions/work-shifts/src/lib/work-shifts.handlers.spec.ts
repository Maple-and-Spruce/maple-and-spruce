import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkShift } from '@maple/ts/domain';

const m = vi.hoisted(() => ({
  shifts: {
    findSince: vi.fn(),
    findByDate: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    startApproval: vi.fn(),
    finishApproval: vi.fn(),
    cancelApproval: vi.fn(),
  },
  settings: { get: vi.fn(), set: vi.fn() },
  labor: { createTimecard: vi.fn(), listTeamMembers: vi.fn() },
  requirePin: vi.fn(),
  Refused: class extends Error {},
}));
vi.mock('@maple/firebase/database', () => ({
  WorkShiftRepository: m.shifts,
  WorkShiftSettingsRepository: m.settings,
}));
vi.mock('@maple/firebase/functions', () => {
  const thrower = (code: string) => (message: unknown) => {
    throw Object.assign(new Error(JSON.stringify(message)), { code });
  };
  return {
    throwFailedPrecondition: thrower('failed-precondition'),
    throwInvalidArgument: thrower('invalid-argument'),
    throwNotFound: thrower('not-found'),
    throwValidationError: thrower('invalid-argument'),
  };
});
vi.mock('@maple/firebase/square', () => ({
  TimecardRefusedError: m.Refused,
  Square: class {
    locationId = 'LOC';
    laborService = m.labor;
  },
}));
vi.mock('./pin-gate', () => ({ requirePin: m.requirePin }));

import {
  approveWorkShift,
  deleteMyWorkShift,
  deleteWorkShift,
  getMyWorkShifts,
  getWorkShifts,
  getWorkShiftSettings,
  saveMyWorkShift,
  saveWorkShift,
  saveWorkShiftSettings,
} from './work-shifts.handlers';

const updatedAt = new Date('2026-12-12T20:00:00Z');
const pay = { teamMemberId: 'TM1', rateCents: { shop: 1100, handyman: 1700, lessons: 2300 } };
const input = {
  date: '2026-12-12',
  startTime: '12:00',
  endTime: '14:30',
  kind: 'shop' as const,
};
const shift: WorkShift = { ...input, id: 's1', status: 'pending', createdAt: updatedAt, updatedAt };
const approving: WorkShift = {
  ...shift,
  status: 'approving',
  teamMemberId: 'TM1',
  hourlyRateCents: 1100,
};
const secrets = { SQUARE_ACCESS_TOKEN: 't' };
const strings = { SQUARE_ENV: 'LOCAL', SQUARE_LOCATION_ID: 'LOC', SALES_TAX_RATE: '6' };
const approve = () =>
  approveWorkShift({ id: 's1', updatedAt }, { uid: 'admin-1' }, secrets, strings);

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ now: new Date('2026-12-12T21:00:00Z') });
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  m.shifts.findByDate.mockResolvedValue([]);
  m.shifts.create.mockResolvedValue(shift);
  m.settings.get.mockResolvedValue({ hasPin: true, settings: pay });
  m.shifts.startApproval.mockResolvedValue({ ok: true, shift: approving });
  m.shifts.finishApproval.mockResolvedValue({ ...approving, status: 'approved' });
  m.labor.createTimecard.mockResolvedValue('TC1');
});
afterEach(() => vi.useRealTimers());

describe('the PIN routes', () => {
  it.each([
    ['getMyWorkShifts', () => getMyWorkShifts({ pin: 'x' }, {})],
    ['saveMyWorkShift', () => saveMyWorkShift({ pin: 'x', shift: input }, {})],
    ['deleteMyWorkShift', () => deleteMyWorkShift({ pin: 'x', id: 's1' }, {})],
  ])('%s does nothing with a wrong PIN', async (_name, call) => {
    m.requirePin.mockRejectedValue(new Error('wrong pin'));
    await expect(call()).rejects.toThrow('wrong pin');
    for (const method of Object.values(m.shifts)) expect(method).not.toHaveBeenCalled();
  });

  it('list this pay period and the last, without pay or Square ids', async () => {
    m.shifts.findSince.mockResolvedValue([{ ...approving, squareTimecardId: 'TC', note: 'Hi' }]);
    const { shifts } = await getMyWorkShifts({ pin: '482913' }, {});
    expect(m.shifts.findSince).toHaveBeenCalledWith('2026-11-16');
    expect(shifts).toEqual([{ ...input, id: 's1', note: 'Hi', status: 'approving' }]);
  });

  it('save and delete', async () => {
    expect((await saveMyWorkShift({ pin: '1', shift: input }, {})).shift).toEqual({
      ...input,
      id: 's1',
      status: 'pending',
    });
    m.shifts.delete.mockResolvedValue(undefined);
    expect(await deleteMyWorkShift({ pin: '1', id: 's1' }, {})).toEqual({ success: true });
  });
});

describe('saving a shift', () => {
  it('refuses bad input before touching storage', async () => {
    await expect(
      saveWorkShift({ shift: { ...input, endTime: '11:00' } })
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(m.shifts.findByDate).not.toHaveBeenCalled();
  });

  it('refuses hours that overlap another shift', async () => {
    m.shifts.findByDate.mockResolvedValue([{ ...shift, id: 'other' }]);
    await expect(saveWorkShift({ shift: input })).rejects.toThrow('12:00 PM to 2:30 PM');
    expect(m.shifts.create).not.toHaveBeenCalled();
  });

  it('changes a waiting shift, not counting it as its own overlap', async () => {
    m.shifts.findByDate.mockResolvedValue([shift]);
    m.shifts.update.mockResolvedValue({ ok: true, shift });
    await saveWorkShift({ id: 's1', shift: input });
    expect(m.shifts.update).toHaveBeenCalledWith('s1', input);
  });

  it('refuses to change or delete an approved one', async () => {
    m.shifts.update.mockResolvedValue({ ok: false, reason: 'locked' });
    m.shifts.delete.mockResolvedValue('locked');
    await expect(saveWorkShift({ id: 's1', shift: input })).rejects.toThrow('already approved');
    await expect(deleteWorkShift({ id: 's1' })).rejects.toThrow('already approved');
  });

  it('says when a shift is gone', async () => {
    m.shifts.delete.mockResolvedValue('not-found');
    await expect(deleteWorkShift({ id: 's1' })).rejects.toMatchObject({ code: 'not-found' });
    await expect(deleteWorkShift({ id: '' })).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

describe('approveWorkShift', () => {
  it('makes the timecard, then marks the shift approved', async () => {
    const result = await approve();
    expect(m.shifts.startApproval).toHaveBeenCalledWith('s1', updatedAt, pay);
    expect(m.labor.createTimecard).toHaveBeenCalledWith({
      idempotencyKey: expect.stringMatching(/^shift-s1-[0-9a-f]{16}$/),
      locationId: 'LOC',
      teamMemberId: 'TM1',
      startAt: '2026-12-12T12:00:00-05:00',
      endAt: '2026-12-12T14:30:00-05:00',
      hourlyRateCents: 1100,
    });
    expect(m.shifts.finishApproval).toHaveBeenCalledWith('s1', 'TC1', 'admin-1');
    expect(result.shift.status).toBe('approved');
  });

  it('unlocks the shift when Square refuses it, and says why', async () => {
    m.labor.createTimecard.mockRejectedValue(new m.Refused('Overlaps another timecard'));
    await expect(approve()).rejects.toThrow('Overlaps another timecard');
    expect(m.shifts.cancelApproval).toHaveBeenCalledWith('s1');
    expect(m.shifts.finishApproval).not.toHaveBeenCalled();
  });

  it('keeps it locked when the answer is unknown, and retries with the same key', async () => {
    m.labor.createTimecard.mockRejectedValueOnce(new Error('timeout'));
    await expect(approve()).rejects.toThrow('Approve this shift again');
    expect(m.shifts.cancelApproval).not.toHaveBeenCalled();

    await approve();
    const [first, second] = m.labor.createTimecard.mock.calls;
    expect(second[0]).toEqual(first[0]);
  });

  it('uses another key once the hours change', async () => {
    await approve();
    m.shifts.startApproval.mockResolvedValue({ ok: true, shift: { ...approving, endTime: '15:00' } });
    await approve();
    const [first, second] = m.labor.createTimecard.mock.calls;
    expect(second[0].idempotencyKey).not.toBe(first[0].idempotencyKey);
  });

  it.each(['changed', 'locked', 'not-found', 'no-rate'])('sends nothing when it is %s', async (reason) => {
    m.shifts.startApproval.mockResolvedValue({ ok: false, reason });
    await expect(approve()).rejects.toThrow();
    expect(m.labor.createTimecard).not.toHaveBeenCalled();
  });

  it('says where to set a missing rate', async () => {
    m.shifts.startApproval.mockResolvedValue({ ok: false, reason: 'no-rate' });
    await expect(approve()).rejects.toThrow('no pay rate yet. Set it in Settings');
  });

  it('needs settings and a version', async () => {
    m.settings.get.mockResolvedValue({ hasPin: false });
    await expect(approve()).rejects.toThrow('Set the pay rates');
    await expect(
      approveWorkShift({ id: 's1', updatedAt: undefined as unknown as Date }, {}, secrets, strings)
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(m.shifts.startApproval).not.toHaveBeenCalled();
  });
});

describe('the admin list and settings', () => {
  it('lists shifts with the current rates', async () => {
    m.shifts.findSince.mockResolvedValue([shift]);
    expect(await getWorkShifts({})).toEqual({ shifts: [shift], rateCents: pay.rateCents });
    m.settings.get.mockResolvedValue({ hasPin: false });
    expect(await getWorkShifts({})).toEqual({ shifts: [shift] });
  });

  it('reads settings with the Square team', async () => {
    m.labor.listTeamMembers.mockResolvedValue([{ id: 'TM1', name: 'Alder Test' }]);
    expect(await getWorkShiftSettings({}, {}, secrets, strings)).toEqual({
      hasPin: true,
      settings: pay,
      teamMembers: [{ id: 'TM1', name: 'Alder Test' }],
    });
  });

  it('saves valid settings only', async () => {
    m.settings.set.mockResolvedValue({ hasPin: true, settings: pay });
    expect(await saveWorkShiftSettings({ ...pay, pin: '482913' }, { uid: 'a' })).toEqual({
      hasPin: true,
      settings: pay,
    });
    expect(m.settings.set).toHaveBeenCalledWith(pay, '482913', 'a');
    await expect(saveWorkShiftSettings({ ...pay, pin: '123456' }, {})).rejects.toMatchObject({
      code: 'invalid-argument',
    });
  });
});

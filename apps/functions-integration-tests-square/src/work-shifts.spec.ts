/**
 * Staff hours: typed in with a PIN, approved by an admin, sent to Square.
 *
 * Runs the real routes in the emulator, with Square served by the mock
 * (`routes/labor.ts`). What only this level proves: the public routes open with
 * a PIN and no login and lock after wrong ones, nothing reaches Square before
 * approval, a lost answer never makes a second timecard, and only an admin can
 * approve or see pay.
 */
import {
  ADMIN_USER,
  NON_ADMIN_USER,
  callFunction,
  clearAuthEmulator,
  clearFirestoreEmulator,
  createTestUser,
  EMULATOR_CONFIG,
  getFirestoreDoc,
  setFirestoreDoc,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import { addDaysToDateKey, studioDateTime, studioNow } from '@maple/ts/domain';
import type { WorkShiftInput } from '@maple/ts/domain';
import type {
  ApproveWorkShiftResponse,
  GetMyWorkShiftsResponse,
  GetWorkShiftSettingsResponse,
  GetWorkShiftsResponse,
  SaveMyWorkShiftResponse,
} from '@maple/ts/firebase/api-types';

const SQUARE_MOCK = EMULATOR_CONFIG.squareMockServerUrl;
const PIN = '482913';
const yesterday = addDaysToDateKey(studioNow(new Date()).date, -1);
const shift: WorkShiftInput = {
  date: yesterday,
  startTime: '12:00',
  endTime: '14:30',
  kind: 'handyman',
  note: 'Hung shelves',
};

async function timecards(): Promise<Record<string, unknown>[]> {
  const body = (await (await fetch(`${SQUARE_MOCK}/_mock/timecards`)).json()) as {
    timecards: Record<string, unknown>[];
  };
  return body.timecards;
}

describe('staff hours', () => {
  let admin: TestUser;
  let nonAdmin: TestUser;

  const call = <Res>(route: string, data: object, user?: TestUser) =>
    callFunction<object, Res>({
      functionName: `workShifts/${route}`,
      data,
      idToken: user?.idToken,
    });

  const enter = (change: Partial<WorkShiftInput> = {}, id?: string) =>
    call<SaveMyWorkShiftResponse>('saveMyWorkShift', { pin: PIN, id, shift: { ...shift, ...change } });

  const list = async () => (await call<GetWorkShiftsResponse>('getWorkShifts', {}, admin)).data!;

  const approve = async (id: string, user = admin) => {
    const { updatedAt } = (await list()).shifts.find((s) => s.id === id)!;
    return call<ApproveWorkShiftResponse>('approveWorkShift', { id, updatedAt }, user);
  };

  beforeAll(async () => {
    await clearAuthEmulator();
    admin = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    nonAdmin = await createTestUser(NON_ADMIN_USER.email, NON_ADMIN_USER.password);
  }, 30000);

  beforeEach(async () => {
    await fetch(`${SQUARE_MOCK}/_mock/reset`, { method: 'POST' });
    await clearFirestoreEmulator();
    await setFirestoreDoc('admins', admin.uid, {
      userId: admin.uid,
      email: admin.email,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const saved = await call(
      'saveWorkShiftSettings',
      { teamMemberId: 'TM-alder', rateCents: { shop: 1100, handyman: 1700, lessons: 2300 }, pin: PIN },
      admin
    );
    expect(saved.status).toBe(200);
  }, 30000);

  it('goes from typed in, to approved, to one Square timecard', async () => {
    const entered = await enter();
    expect(entered.status).toBe(200);
    const id = entered.data!.shift.id;
    expect(await timecards()).toEqual([]);

    const approved = await approve(id);
    expect(approved.data?.shift).toMatchObject({ status: 'approved', squareTimecardId: 'TC-1' });
    expect(await timecards()).toEqual([
      expect.objectContaining({
        team_member_id: 'TM-alder',
        start_at: studioDateTime(yesterday, '12:00'),
        end_at: studioDateTime(yesterday, '14:30'),
        wage: {
          title: 'Clerk',
          job_id: 'JOB-clerk',
          hourly_rate: { amount: 1700, currency: 'USD' },
        },
      }),
    ]);

    // Locked now, on both pages.
    expect((await enter({ endTime: '18:00' }, id)).status).not.toBe(200);
    expect((await call('deleteMyWorkShift', { pin: PIN, id })).status).not.toBe(200);
    expect((await approve(id)).status).not.toBe(200);
    expect(await timecards()).toHaveLength(1);
  });

  it('pays lessons at their own rate, and not at all until they have one', async () => {
    // Settings saved before lessons could be entered.
    await setFirestoreDoc('appConfig', 'workShifts', {
      ...(await getFirestoreDoc('appConfig', 'workShifts')),
      rateCents: { shop: 1100, handyman: 1700 },
    });
    const id = (await enter({ kind: 'lessons', note: undefined })).data!.shift.id;
    const refused = await approve(id);
    expect(JSON.stringify(refused.raw)).toContain('no pay rate yet');
    expect(await timecards()).toEqual([]);
    expect((await list()).shifts[0].status).toBe('pending');

    await call(
      'saveWorkShiftSettings',
      { teamMemberId: 'TM-alder', rateCents: { shop: 1100, handyman: 1700, lessons: 2300 } },
      admin
    );
    expect((await approve(id)).data?.shift).toMatchObject({ kind: 'lessons', status: 'approved' });
    expect(await timecards()).toEqual([
      expect.objectContaining({
        wage: expect.objectContaining({ hourly_rate: { amount: 2300, currency: 'USD' } }),
      }),
    ]);
  });

  it('never shows pay on the PIN page', async () => {
    const id = (await enter()).data!.shift.id;
    await approve(id);
    const mine = await call<GetMyWorkShiftsResponse>('getMyWorkShifts', { pin: PIN });
    expect(mine.data?.shifts).toEqual([{ ...shift, id, status: 'approved' }]);
  });

  it('makes one timecard when Square’s answer is lost and it is approved again', async () => {
    const id = (await enter()).data!.shift.id;
    await fetch(`${SQUARE_MOCK}/_mock/timecards/lose-answer`, { method: 'POST' });
    expect((await approve(id)).status).not.toBe(200);
    expect((await list()).shifts[0].status).toBe('approving');
    expect((await enter({ endTime: '18:00' }, id)).status).not.toBe(200);

    expect((await approve(id)).data?.shift.status).toBe('approved');
    expect(await timecards()).toHaveLength(1);
  }, 30000);

  it('gives a shift back to be fixed when Square refuses it', async () => {
    const first = (await enter()).data!.shift.id;
    await approve(first);
    // A timecard our records do not know about, such as a lesson added in Square.
    await clearShift(first);
    const second = (await enter({ startTime: '14:00', endTime: '15:00' })).data!.shift.id;
    const refused = await approve(second);
    expect(JSON.stringify(refused.raw)).toContain('overlaps an existing timecard');
    expect((await enter({ startTime: '14:30', endTime: '15:00' }, second)).status).toBe(200);
    expect((await approve(second)).status).toBe(200);
  });

  /** Moves a shift out of the way of our own overlap check. */
  async function clearShift(id: string): Promise<void> {
    await setFirestoreDoc('workShifts', id, { date: '2020-01-01', status: 'approved' });
  }

  it('refuses hours that overlap ones already entered', async () => {
    await enter();
    const overlapping = await enter({ startTime: '14:00', endTime: '16:00' });
    expect(JSON.stringify(overlapping.raw)).toContain('overlap');
    expect((await enter({ startTime: '14:30', endTime: '16:00' })).status).toBe(200);
  });

  it('locks after five wrong PINs, even for the right one', async () => {
    // Right ones do not count toward it.
    for (let i = 0; i < 6; i++) {
      expect((await call('getMyWorkShifts', { pin: PIN })).status).toBe(200);
    }
    for (let i = 0; i < 5; i++) {
      expect((await call('getMyWorkShifts', { pin: '111222' })).status).toBe(403);
    }
    const locked = await call('getMyWorkShifts', { pin: PIN });
    expect(locked.status).not.toBe(200);
    expect(JSON.stringify(locked.raw)).toContain('Too many wrong PINs');
    expect((await enter()).status).not.toBe(200);
  });

  it('holds the limit when guesses arrive all at once', async () => {
    const statuses = await Promise.all(
      Array.from({ length: 12 }, () =>
        call('getMyWorkShifts', { pin: '111222' }).then((r) => r.status)
      )
    );
    expect(statuses.filter((status) => status === 403).length).toBeLessThanOrEqual(5);
  }, 30000);

  it('keeps the admin routes to admins', async () => {
    const { id } = (await enter()).data!.shift;
    expect((await approve(id, nonAdmin)).status).toBe(403);
    for (const route of ['getWorkShifts', 'getWorkShiftSettings', 'saveWorkShiftSettings']) {
      expect((await call(route, { pin: PIN }, nonAdmin)).status).toBe(403);
      expect((await call(route, { pin: PIN })).status).toBe(401);
    }
    expect(await timecards()).toEqual([]);
  });

  it('offers the Square team in settings and never the PIN', async () => {
    const { data } = await call<GetWorkShiftSettingsResponse>('getWorkShiftSettings', {}, admin);
    expect(data).toEqual({
      hasPin: true,
      settings: { teamMemberId: 'TM-alder', rateCents: { shop: 1100, handyman: 1700, lessons: 2300 } },
      teamMembers: [{ id: 'TM-alder', name: 'Alder Test' }],
    });
  });
});

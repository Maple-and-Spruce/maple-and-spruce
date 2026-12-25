import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SquareError, type SquareClient } from 'square';
import { LaborService, TimecardRefusedError } from './labor.service';

const createTimecard = vi.fn();
const getMember = vi.fn();
const search = vi.fn();
const labor = new LaborService({
  labor: { createTimecard },
  teamMembers: { get: getMember, search },
} as unknown as SquareClient);

const input = {
  idempotencyKey: 'key-1',
  locationId: 'LOC',
  teamMemberId: 'TM1',
  startAt: '2026-12-12T12:00:00-05:00',
  endAt: '2026-12-12T16:30:00-05:00',
  hourlyRateCents: 1100,
};

const squareError = (statusCode: number, detail?: string) =>
  new SquareError({
    statusCode,
    body: { errors: detail ? [{ category: 'INVALID_REQUEST_ERROR', code: 'BAD_REQUEST', detail }] : [] },
  });

describe('LaborService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMember.mockResolvedValue({
      teamMember: { wageSetting: { jobAssignments: [{ jobTitle: 'Clerk', jobId: 'JOB' }] } },
    });
    createTimecard.mockResolvedValue({ timecard: { id: 'TC1' } });
  });

  it('creates a finished timecard under the member’s job at our rate', async () => {
    expect(await labor.createTimecard(input)).toBe('TC1');
    expect(createTimecard).toHaveBeenCalledWith({
      idempotencyKey: 'key-1',
      timecard: {
        locationId: 'LOC',
        teamMemberId: 'TM1',
        startAt: input.startAt,
        endAt: input.endAt,
        wage: { title: 'Clerk', jobId: 'JOB', hourlyRate: { amount: 1100n, currency: 'USD' } },
      },
    });
  });

  it('leaves the job off when the member has none', async () => {
    getMember.mockResolvedValue({ teamMember: {} });
    await labor.createTimecard(input);
    expect(createTimecard.mock.calls[0][0].timecard.wage).toEqual({
      hourlyRate: { amount: 1100n, currency: 'USD' },
    });
  });

  it('says when Square refused, with its reason', async () => {
    createTimecard.mockRejectedValue(squareError(400, 'Overlaps another timecard'));
    const refused = labor.createTimecard(input);
    await expect(refused).rejects.toBeInstanceOf(TimecardRefusedError);
    await expect(refused).rejects.toThrow('Overlaps another timecard');
  });

  it.each([500, 408, undefined])('does not call status %s a refusal', async (status) => {
    createTimecard.mockRejectedValue(
      status === undefined ? new Error('timeout') : squareError(status)
    );
    await expect(labor.createTimecard(input)).rejects.not.toBeInstanceOf(TimecardRefusedError);
  });

  it('treats an answer without a timecard as unknown', async () => {
    createTimecard.mockResolvedValue({});
    await expect(labor.createTimecard(input)).rejects.toThrow('no timecard');
  });

  it('lists every page of active members by name', async () => {
    search
      .mockResolvedValueOnce({
        teamMembers: [{ id: 'b', givenName: 'Wren', familyName: 'Test' }, { givenName: 'No id' }],
        cursor: 'next',
      })
      .mockResolvedValueOnce({ teamMembers: [{ id: 'a', givenName: 'Alder' }, { id: 'c' }] });
    expect(await labor.listTeamMembers()).toEqual([
      { id: 'a', name: 'Alder' },
      { id: 'c', name: 'Unnamed team member' },
      { id: 'b', name: 'Wren Test' },
    ]);
    expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'next' }));
  });
});

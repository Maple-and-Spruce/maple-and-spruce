import { describe, expect, it } from 'vitest';
import type { Class } from './class';
import { describeRegistrationActivity } from './registration-activity';
import {
  appendStaffNote,
  describeClassForMove,
  movePriceDifferenceCents,
  moveSeatsProblem,
  moveSourceProblem,
  moveStaffNotes,
  moveTargetProblem,
  openSeats,
} from './registration-move';

const NOW = new Date('2026-12-25T15:00:00Z');
const later = { dateTime: new Date('2027-01-09T15:00:00Z') };
const target = {
  id: 'class-2',
  name: 'Wheel Pottery',
  status: 'published',
  capacity: 8,
  sessions: [later],
} as unknown as Class;
const on = { classId: 'class-1' };

describe('moveSourceProblem', () => {
  it('allows a confirmed registration and a no-show', () => {
    expect(moveSourceProblem({ status: 'confirmed' })).toBeUndefined();
    expect(moveSourceProblem({ status: 'no-show' })).toBeUndefined();
  });

  it.each([
    [{ status: 'pending' as const }, /not been paid/],
    [{ status: 'cancelled' as const }, /already cancelled/],
    [{ status: 'refunded' as const }, /already refunded/],
    [{ status: 'confirmed' as const, slotStart: NOW }, /private group hour/],
    [{ status: 'cancelled' as const, movedToRegistrationId: 'r' }, /already moved/],
  ])('refuses %o', (registration, reason) => {
    expect(moveSourceProblem(registration)).toMatch(reason);
  });
});

describe('moveTargetProblem', () => {
  it('allows a published class ahead, even with online sign-up closed', () => {
    expect(moveTargetProblem(target, on, NOW)).toBeUndefined();
    expect(
      moveTargetProblem({ ...target, registrationClosesAt: NOW } as Class, on, NOW)
    ).toBeUndefined();
  });

  it.each([
    [{ id: 'class-1' }, /already on that class/],
    [{ status: 'draft' }, /not published/],
    [{ format: 'privateHours' }, /by the hour/],
    [{ sessions: [] }, /no dates/],
    [{ sessions: [later, { dateTime: new Date('2026-12-20T15:00:00Z') }] }, /already started/],
  ])('refuses %o', (overrides, reason) => {
    expect(moveTargetProblem({ ...target, ...overrides } as Class, on, NOW)).toMatch(reason);
  });
});

describe('seats and price', () => {
  it('needs room for every spot on the registration', () => {
    expect(moveSeatsProblem(2, 2)).toBeUndefined();
    expect(moveSeatsProblem(1, 2)).toBe(
      'That class has 1 open spot, and this registration needs 2'
    );
    expect(moveSeatsProblem(0, 1)).toBe('That class is full');
    expect(openSeats(target, 10)).toBe(0);
  });

  it('compares what was paid before tax with the new price for the same spots', () => {
    const paid = { subtotalCents: 9000, quantity: 2 };
    expect(movePriceDifferenceCents(paid, 5000)).toBe(1000);
    expect(movePriceDifferenceCents(paid, 4000)).toBe(-1000);
  });
});

describe('what staff read afterwards', () => {
  it('names the class and date on both sides, and who did it', () => {
    const notes = moveStaffNotes({
      from: { name: 'Mosaics', sessions: [{ dateTime: new Date('2026-12-12T23:00:00Z') }] },
      to: target,
      fromRegistrationId: 'reg-1',
      toRegistrationId: 'reg-2',
      at: NOW,
      by: 'staff@example.com',
      note: ' Owes $10, paying in class ',
    });
    expect(notes.onOriginal).toBe(
      'Moved to Wheel Pottery (Sat, Jan 9, 2027, 10:00 AM) on Dec 25, 2026 by staff@example.com. ' +
        'No refund. New registration: reg-2. Owes $10, paying in class'
    );
    expect(notes.onNew).toBe(
      'Moved from Mosaics (Sat, Dec 12, 2026, 6:00 PM) on Dec 25, 2026 by staff@example.com. ' +
        'The payment moved with it. Original registration: reg-1. Owes $10, paying in class'
    );
  });

  it('copes with a class that is gone or has no dates', () => {
    expect(describeClassForMove(undefined)).toBe('a class no longer in the portal');
    expect(describeClassForMove({ name: 'Mosaics', sessions: [] })).toBe('Mosaics');
  });

  it('keeps earlier staff notes', () => {
    expect(appendStaffNote('Called', 'Moved')).toBe('Called\n\nMoved');
    expect(appendStaffNote(undefined, 'Moved')).toBe('Moved');
  });

  it('reads as a move in the history', () => {
    const activity = { id: 'a', at: NOW, otherClassLabel: 'Wheel Pottery (Sat)' };
    expect(describeRegistrationActivity({ ...activity, type: 'moved-to' })).toBe(
      'Moved to Wheel Pottery (Sat), no refund'
    );
    expect(describeRegistrationActivity({ ...activity, type: 'moved-from' })).toBe(
      'Moved from Wheel Pottery (Sat)'
    );
  });
});

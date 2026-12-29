import { describe, expect, it } from 'vitest';
import {
  addedTeaching,
  buildPlanMonth,
  ideaTeacher,
  planMonthParam,
  seatsSold,
  sessionInstant,
} from './plan-month-view';
import {
  CALENDAR_NOW,
  calendarClass,
  planningClasses,
  planningInstructors,
  planningRegistrations,
} from '../dashboard/class-calendar-fixtures';

const teach = (instructorId: string | undefined, durationMinutes: number) => ({
  instructorId,
  durationMinutes,
});

describe('buildPlanMonth', () => {
  it('sorts the month into listed, drafts and ideas, without pottery', () => {
    const wheel = calendarClass('wheel', 'Try the Wheel', ['2027-02-23'], { status: 'draft' });
    const plan = buildPlanMonth(
      [...planningClasses, wheel],
      planningRegistrations,
      '2027-02',
      CALENDAR_NOW
    );
    expect(plan.listed.map((c) => c.id)).toEqual(['series-feb']);
    expect(plan.drafts.map((c) => c.id)).toEqual(['basket-feb']);
    expect(plan.ideas.map((i) => i.sourceClassId).sort()).toEqual([
      'copper-2',
      'fabric-1',
      'glass-1',
    ]);
  });

  it('counts a no-show as sold, a cancellation not', () => {
    const reg = (status: 'no-show' | 'cancelled') => ({ classId: 'c', quantity: 2, status });
    expect(seatsSold([reg('no-show'), reg('cancelled')])).toEqual(new Map([['c', 2]]));
  });
});

describe('teaching time', () => {
  it('names the teacher, with hours only for staff', () => {
    expect(ideaTeacher(teach('ins-ada', 90), planningInstructors)).toBe('Ada, 1.5 h');
    expect(ideaTeacher(teach('ins-guest', 120), planningInstructors)).toBe('Olive, guest');
    expect(ideaTeacher(teach(undefined, 90), planningInstructors)).toBe('No instructor');
  });

  it('adds up staff hours by person', () => {
    const staff = [...planningInstructors, { id: 'ins-ben', name: 'Ben Teacher' }];
    expect(
      addedTeaching(
        [teach('ins-ada', 90), teach('ins-ada', 180), teach('ins-ben', 60), teach('ins-guest', 90)],
        staff
      )
    ).toBe('Adds 4.5 h of teaching for Ada and 1 h of teaching for Ben');
    expect(addedTeaching([teach('ins-guest', 90)], staff)).toBe(
      'Adds no teaching hours for staff'
    );
  });
});

describe('dates', () => {
  it('reads a date and time on the studio clock, in winter and summer', () => {
    expect(sessionInstant('2027-02-10', '18:00').toISOString()).toBe('2027-02-10T23:00:00.000Z');
    expect(sessionInstant('2027-07-10', '18:30').toISOString()).toBe('2027-07-10T22:30:00.000Z');
  });

  it('plans next month when the address names none', () => {
    expect(planMonthParam('2027-03', CALENDAR_NOW)).toBe('2027-03');
    expect(planMonthParam(null, CALENDAR_NOW)).toBe('2027-01');
    expect(planMonthParam('march', CALENDAR_NOW)).toBe('2027-01');
  });
});

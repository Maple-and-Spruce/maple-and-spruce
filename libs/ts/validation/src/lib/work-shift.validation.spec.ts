import { describe, expect, it } from 'vitest';
import { workShiftSettingsValidation, workShiftValidation } from './work-shift.validation';

// 3:00 PM on Saturday, Dec 12 at the studio.
const NOW = new Date('2026-12-12T20:00:00Z');
const valid = { date: '2026-12-12', startTime: '10:00', endTime: '14:30', kind: 'shop' };
const errors = (change: object) => workShiftValidation({ ...valid, ...change }, NOW).getErrors();

describe('workShiftValidation', () => {
  it('passes a finished shift', () => {
    expect(workShiftValidation(valid, NOW).hasErrors()).toBe(false);
    expect(errors({ note: 'Hung shelves' })).toEqual({});
  });

  it.each([
    [{ date: '' }, 'date', 'Pick a date'],
    [{ date: '2026-12-13' }, 'date', 'The date is in the future'],
    [{ date: '2026-10-01' }, 'date', 'Shifts can be entered up to 45 days back'],
    [{ startTime: '' }, 'startTime', 'Enter a start time'],
    [{ endTime: '' }, 'endTime', 'Enter an end time'],
    [{ endTime: '10:00' }, 'endTime', 'The end time must be after the start time'],
    [{ endTime: '15:01' }, 'endTime', 'The end time has not happened yet'],
    [{ kind: 'teaching' }, 'kind', 'Pick the kind of work'],
    [{ note: 'x'.repeat(201) }, 'note', 'Keep the note under 200 characters'],
    [{ note: 5 }, 'note', 'Keep the note under 200 characters'],
  ])('refuses %o', (change, field, message) => {
    expect(errors(change)[field]).toContain(message);
  });

  it('refuses a shift over 12 hours', () => {
    expect(
      errors({ date: '2026-12-11', startTime: '01:00', endTime: '13:01' })['endTime']
    ).toEqual(['A shift can be at most 12 hours. Check AM and PM']);
  });
});

describe('workShiftSettingsValidation', () => {
  const settings = { teamMemberId: 'TM1', rateCents: { shop: 1100, handyman: 1700, lessons: 2300 } };

  it('passes with or without a new PIN', () => {
    expect(workShiftSettingsValidation(settings).hasErrors()).toBe(false);
    expect(workShiftSettingsValidation({ ...settings, pin: '482913' }).hasErrors()).toBe(false);
  });

  it.each(['1234', '12345a', '000000', '123456', '987654', 482913])('refuses PIN %s', (pin) => {
    expect(workShiftSettingsValidation({ ...settings, pin }).hasErrors('pin')).toBe(true);
  });

  it('needs a team member and every rate', () => {
    const result = workShiftSettingsValidation({ teamMemberId: '', rateCents: { shop: 0 } });
    expect(Object.keys(result.getErrors()).sort()).toEqual([
      'rateCents.handyman',
      'rateCents.lessons',
      'rateCents.shop',
      'teamMemberId',
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import {
  addDaysToDateKey,
  findOverlappingWorkShift,
  formatPayPeriod,
  formatWorkMinutes,
  formatWorkShiftDate,
  formatWorkShiftTime,
  groupWorkShiftsByPayPeriod,
  isWorkShiftDate,
  parseWorkShiftTime,
  payPeriodFor,
  studioDateTime,
  studioNow,
  totalWorkShiftMinutes,
  workShiftDuration,
  workShiftMinutes,
  workShiftRateCents,
  workShiftTimeOptions,
  type WorkShiftInput,
} from './work-shift';

const shift = (
  date: string,
  startTime: string,
  endTime: string,
  id = `${date}-${startTime}`
): WorkShiftInput & { id: string } => ({ id, date, startTime, endTime, kind: 'shop' });

describe('dates and times', () => {
  it('accepts only real calendar dates', () => {
    expect(isWorkShiftDate('2026-12-12')).toBe(true);
    expect(isWorkShiftDate('2026-02-30')).toBe(false);
    expect(isWorkShiftDate('2026-13-01')).toBe(false);
    expect(isWorkShiftDate('12/12/2026')).toBe(false);
    expect(isWorkShiftDate(undefined)).toBe(false);
  });

  it('reads HH:mm', () => {
    expect(workShiftMinutes('09:30')).toBe(570);
    expect(workShiftMinutes('24:00')).toBeUndefined();
    expect(workShiftMinutes('9:30')).toBeUndefined();
    expect(workShiftMinutes(null)).toBeUndefined();
  });

  it('measures a shift, never below zero', () => {
    expect(workShiftDuration({ startTime: '13:00', endTime: '16:15' })).toBe(195);
    expect(workShiftDuration({ startTime: '16:00', endTime: '13:00' })).toBe(0);
    expect(workShiftDuration({ startTime: '', endTime: '13:00' })).toBe(0);
    expect(
      totalWorkShiftMinutes([shift('2026-12-01', '09:00', '10:00'), shift('2026-12-02', '09:00', '09:45')])
    ).toBe(105);
  });

  it('writes them for people', () => {
    expect(formatWorkMinutes(195)).toBe('3 h 15 min');
    expect(formatWorkMinutes(240)).toBe('4 h');
    expect(formatWorkMinutes(45)).toBe('45 min');
    expect(formatWorkShiftTime('00:05')).toBe('12:05 AM');
    expect(formatWorkShiftTime('12:30')).toBe('12:30 PM');
    expect(formatWorkShiftTime('17:00')).toBe('5:00 PM');
    expect(formatWorkShiftTime('soon')).toBe('soon');
    expect(formatWorkShiftDate('2026-12-12')).toBe('Sat, Dec 12');
  });

  it('steps days across a month', () => {
    expect(addDaysToDateKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDateKey('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('knows the studio date late at night, when UTC is already tomorrow', () => {
    expect(studioNow(new Date('2026-12-13T03:30:00Z'))).toEqual({
      date: '2026-12-12',
      minutes: 22 * 60 + 30,
    });
  });
});

describe('studioDateTime', () => {
  it('uses the winter and summer offsets', () => {
    expect(studioDateTime('2026-12-12', '12:00')).toBe('2026-12-12T12:00:00-05:00');
    expect(studioDateTime('2026-07-11', '09:30')).toBe('2026-07-11T09:30:00-04:00');
  });

  it('is right on the days the clocks change', () => {
    expect(studioDateTime('2026-03-08', '01:00')).toBe('2026-03-08T01:00:00-05:00');
    expect(studioDateTime('2026-03-08', '04:00')).toBe('2026-03-08T04:00:00-04:00');
    expect(studioDateTime('2026-11-01', '00:30')).toBe('2026-11-01T00:30:00-04:00');
    expect(studioDateTime('2026-11-01', '03:00')).toBe('2026-11-01T03:00:00-05:00');
  });
});

describe('findOverlappingWorkShift', () => {
  const others = [shift('2026-12-12', '12:00', '16:00', 'a')];

  it('finds an overlap the same day', () => {
    expect(findOverlappingWorkShift(shift('2026-12-12', '15:00', '17:00'), others)?.id).toBe('a');
  });

  it('allows back to back shifts, other days, and the shift itself', () => {
    expect(findOverlappingWorkShift(shift('2026-12-12', '16:00', '17:00'), others)).toBeUndefined();
    expect(findOverlappingWorkShift(shift('2026-12-13', '12:00', '16:00'), others)).toBeUndefined();
    expect(findOverlappingWorkShift(others[0], others, 'a')).toBeUndefined();
  });
});

describe('pay periods', () => {
  it('splits the month at the 15th', () => {
    expect(payPeriodFor('2026-12-15')).toEqual({ start: '2026-12-01', end: '2026-12-15' });
    expect(payPeriodFor('2026-12-16')).toEqual({ start: '2026-12-16', end: '2026-12-31' });
    expect(payPeriodFor('2028-02-20')).toEqual({ start: '2028-02-16', end: '2028-02-29' });
  });

  it('writes a period for people', () => {
    expect(formatPayPeriod(payPeriodFor('2026-12-20'))).toBe('Dec 16 to Dec 31');
  });

  it('groups newest first', () => {
    const groups = groupWorkShiftsByPayPeriod([
      shift('2026-12-02', '09:00', '10:00'),
      shift('2026-12-20', '09:00', '10:00'),
      shift('2026-12-02', '13:00', '14:00'),
    ]);
    expect(groups.map((g) => g.period.start)).toEqual(['2026-12-16', '2026-12-01']);
    expect(groups[1].shifts.map((s) => s.startTime)).toEqual(['13:00', '09:00']);
  });
});

describe('typing a time', () => {
  it.each([
    ['9', '09:00'],
    ['930', '09:30'],
    ['9:30', '09:30'],
    ['1130', '11:30'],
    ['1', '13:00'],
    ['12', '12:00'],
    ['1:15p', '13:15'],
    ['6 am', '06:00'],
    ['4:30 PM', '16:30'],
    ['12:05 a.m.', '00:05'],
    ['16:30', '16:30'],
    ['0900', '09:00'],
  ])('reads %s as %s', (text, time) => {
    expect(parseWorkShiftTime(text)).toBe(time);
  });

  it.each(['', 'noon', '9:3', '25', '9:75', '16:30 pm', '930 to 5'])('refuses "%s"', (text) => {
    expect(parseWorkShiftTime(text)).toBeUndefined();
  });

  it('reads an end time as the next one after the start', () => {
    expect(parseWorkShiftTime('5', '09:00')).toBe('17:00');
    expect(parseWorkShiftTime('11', '09:00')).toBe('11:00');
    expect(parseWorkShiftTime('8', '16:00')).toBe('20:00');
    expect(parseWorkShiftTime('8a', '16:00')).toBe('08:00');
  });
});

describe('workShiftRateCents', () => {
  const rates = { shop: 1100, handyman: 1700 };

  it('is the rate for the kind, or the one it was approved at', () => {
    expect(workShiftRateCents({ kind: 'shop' }, rates)).toBe(1100);
    expect(workShiftRateCents({ kind: 'shop', hourlyRateCents: 1000 }, rates)).toBe(1000);
  });

  it('is unknown, never another rate, for a kind with none set', () => {
    expect(workShiftRateCents({ kind: 'lessons' }, rates)).toBeUndefined();
    expect(workShiftRateCents({ kind: 'shop' }, undefined)).toBeUndefined();
  });
});

describe('times to pick', () => {
  it('offers the studio day for a start', () => {
    const options = workShiftTimeOptions();
    expect([options[0], options[1], options.at(-1)]).toEqual(['07:00', '07:15', '21:00']);
  });

  it('offers later times for an end, up to the longest shift or midnight', () => {
    expect(workShiftTimeOptions('09:10').slice(0, 2)).toEqual(['09:15', '09:30']);
    expect(workShiftTimeOptions('09:00').at(-1)).toBe('21:00');
    expect(workShiftTimeOptions('20:00').at(-1)).toBe('23:45');
  });

  it('leaves out times that have not happened', () => {
    expect(workShiftTimeOptions('09:00', 10 * 60 + 5).at(-1)).toBe('10:00');
  });
});

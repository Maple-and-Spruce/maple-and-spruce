import { describe, expect, it } from 'vitest';
import { classMonthPlanValidation } from './class-month-plan.validation';

const errors = (data: Parameters<typeof classMonthPlanValidation>[0]) =>
  Object.keys(classMonthPlanValidation(data).getErrors());

describe('classMonthPlanValidation', () => {
  it('accepts a month, with or without an answer', () => {
    expect(errors({ month: '2027-02' })).toEqual([]);
    expect(errors({ month: '2027-02', quietUntil: '2027-01-11' })).toEqual([]);
    expect(errors({ month: '2027-02', settled: true })).toEqual([]);
  });

  it('refuses anything else as a month', () => {
    for (const month of [undefined, '2027-13', '2027-2', 'classes/2027-02', '2027-02-01']) {
      expect(errors({ month })).toEqual(['month']);
    }
  });

  it('refuses a day that does not exist, and a settled that is not a yes or no', () => {
    expect(errors({ month: '2027-02', quietUntil: '2027-02-30' })).toEqual(['quietUntil']);
    expect(errors({ month: '2027-02', quietUntil: 'soon' })).toEqual(['quietUntil']);
    expect(errors({ month: '2027-02', settled: 'yes' })).toEqual(['settled']);
  });
});

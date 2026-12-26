import { describe, expect, it } from 'vitest';
import { classValidation } from './class.validation';
import { lessonBillingRuleValidation } from './lesson-billing-rule.validation';
import { musicTogetherSemesterValidation } from './music-together-semester.validation';
import { registrationValidation } from './registration.validation';

/**
 * The admin app sends a box left empty as `null` (`date-wire.ts`, #469), so an
 * optional field has to accept `null` as "not given". A check that skips only
 * `undefined` refuses the form with a message about a box nobody filled in.
 */
const suites = {
  classValidation,
  lessonBillingRuleValidation,
  musicTogetherSemesterValidation,
  registrationValidation,
} as unknown as Record<
  string,
  (data: object, field: string) => { hasErrors(field: string): boolean }
>;

describe('an optional field left empty', () => {
  it.each([
    ['classValidation', 'format'],
    ['lessonBillingRuleValidation', 'anchorOffsetDays'],
    ['lessonBillingRuleValidation', 'flatAmountCents'],
    ['lessonBillingRuleValidation', 'lessonsPerCharge'],
    ['musicTogetherSemesterValidation', 'weeks'],
    ['registrationValidation', 'groupSize'],
    ['registrationValidation', 'slotStart'],
  ])('%s accepts null for %s', (suite, field) => {
    expect(suites[suite]({ [field]: null }, field).hasErrors(field)).toBe(false);
  });
});

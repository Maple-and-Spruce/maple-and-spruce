/**
 * Work shift validation. Runs in the `/hours` form and again in the
 * `workShifts` router, which passes its own clock.
 *
 * @see https://vestjs.dev/
 */
import { test, enforce, only } from 'vest';
import {
  WORK_SHIFT_KINDS,
  WORK_SHIFT_MAX_AGE_DAYS,
  WORK_SHIFT_MAX_HOURS,
  WORK_SHIFT_NOTE_MAX_LENGTH,
  WORK_SHIFT_PIN_LENGTH,
  addDaysToDateKey,
  isWorkShiftDate,
  studioNow,
  workShiftMinutes,
} from '@maple/ts/domain';
import { staticSuite } from './static-suite';

export interface WorkShiftValidationInput {
  date?: unknown;
  startTime?: unknown;
  endTime?: unknown;
  kind?: unknown;
  note?: unknown;
}

export const workShiftValidation = staticSuite(
  (data: WorkShiftValidationInput, now: Date, field?: string | string[]) => {
    only(field);

    const today = studioNow(now);
    const date = isWorkShiftDate(data.date) ? data.date : undefined;
    const start = workShiftMinutes(data.startTime);
    const end = workShiftMinutes(data.endTime);

    test('date', 'Pick a date', () => {
      enforce(date).isNotNullish();
    });

    test('date', 'The date is in the future', () => {
      if (date) enforce(date <= today.date).isTruthy();
    });

    test('date', `Shifts can be entered up to ${WORK_SHIFT_MAX_AGE_DAYS} days back`, () => {
      if (date) {
        enforce(date >= addDaysToDateKey(today.date, -WORK_SHIFT_MAX_AGE_DAYS)).isTruthy();
      }
    });

    test('startTime', 'Enter a start time', () => {
      enforce(start).isNotNullish();
    });

    test('endTime', 'Enter an end time', () => {
      enforce(end).isNotNullish();
    });

    test('endTime', 'The end time must be after the start time', () => {
      if (start !== undefined && end !== undefined) enforce(end).greaterThan(start);
    });

    test('endTime', `A shift can be at most ${WORK_SHIFT_MAX_HOURS} hours. Check AM and PM`, () => {
      if (start !== undefined && end !== undefined) {
        enforce(end - start).lessThanOrEquals(WORK_SHIFT_MAX_HOURS * 60);
      }
    });

    test('endTime', 'The end time has not happened yet', () => {
      if (date === today.date && end !== undefined) {
        enforce(end).lessThanOrEquals(today.minutes);
      }
    });

    test('kind', 'Pick the kind of work', () => {
      enforce(WORK_SHIFT_KINDS.some((kind) => kind === data.kind)).isTruthy();
    });

    test('note', `Keep the note under ${WORK_SHIFT_NOTE_MAX_LENGTH} characters`, () => {
      const note = data.note ?? '';
      enforce(typeof note === 'string' && note.length <= WORK_SHIFT_NOTE_MAX_LENGTH).isTruthy();
    });
  }
);

export interface WorkShiftSettingsValidationInput {
  teamMemberId?: unknown;
  rateCents?: unknown;
  /** Left out to keep the current PIN. */
  pin?: unknown;
}

/** Above this an hourly rate is a typing mistake. */
const MAX_RATE_CENTS = 20_000;

const PIN = new RegExp(`^\\d{${WORK_SHIFT_PIN_LENGTH}}$`);

/** One digit repeated, or a straight run: the first PINs anyone would guess. */
function isEasyPin(pin: string): boolean {
  return (
    new Set(pin).size === 1 || '01234567890'.includes(pin) || '09876543210'.includes(pin)
  );
}

export const workShiftSettingsValidation = staticSuite(
  (data: WorkShiftSettingsValidationInput, field?: string | string[]) => {
    only(field);

    test('teamMemberId', 'Pick who the hours are for', () => {
      enforce(typeof data.teamMemberId === 'string' && data.teamMemberId !== '').isTruthy();
    });

    for (const kind of WORK_SHIFT_KINDS) {
      test(`rateCents.${kind}`, 'Enter an hourly rate', () => {
        const rate = (data.rateCents as Record<string, unknown> | undefined)?.[kind];
        enforce(
          typeof rate === 'number' && Number.isInteger(rate) && rate > 0 && rate <= MAX_RATE_CENTS
        ).isTruthy();
      });
    }

    test('pin', `The PIN must be ${WORK_SHIFT_PIN_LENGTH} digits`, () => {
      if (data.pin !== undefined) {
        enforce(typeof data.pin === 'string' && PIN.test(data.pin)).isTruthy();
      }
    });

    test('pin', 'Pick a PIN that is harder to guess', () => {
      if (typeof data.pin === 'string' && PIN.test(data.pin)) {
        enforce(isEasyPin(data.pin)).isFalsy();
      }
    });
  }
);

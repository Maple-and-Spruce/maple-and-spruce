import { describe, expect, it } from 'vitest';
import {
  nextTimeInBlock,
  snapToBlock,
  startMinutesInBlock,
  startOfZonedDay,
} from './lesson-block-slot';

// Tuesdays 11:00 AM – 6:30 PM ET.
const tuesdays = {
  dayOfWeek: 2,
  startMinutes: 11 * 60,
  endMinutes: 18 * 60 + 30,
};

/** An instant, written as ET wall clock for readability. */
const et = (iso: string, offset = '-05:00'): Date => new Date(`${iso}${offset}`);

describe('startMinutesInBlock', () => {
  it('keeps a preferred time that fits', () => {
    expect(startMinutesInBlock(tuesdays, 30, 16 * 60 + 30)).toBe(16 * 60 + 30);
  });

  it('falls back to the block start when the preferred time runs past the end', () => {
    expect(startMinutesInBlock(tuesdays, 60, 18 * 60)).toBe(11 * 60);
  });

  it('falls back to the block start when the preferred time is before it', () => {
    expect(startMinutesInBlock(tuesdays, 30, 9 * 60)).toBe(11 * 60);
  });

  it('is undefined when the lesson is longer than the block', () => {
    expect(
      startMinutesInBlock({ ...tuesdays, endMinutes: 11 * 60 + 30 }, 45)
    ).toBeUndefined();
  });
});

describe('nextTimeInBlock', () => {
  it('opened on a Saturday, lands on the next Tuesday', () => {
    // The case Katie hit: Saturday 2026-12-05 at noon, a Tuesdays block.
    const next = nextTimeInBlock(tuesdays, {
      from: et('2026-12-05T12:00:00'),
      durationMinutes: 30,
      preferredStartMinutes: 12 * 60,
    });
    expect(next?.toISOString()).toBe(et('2026-12-08T12:00:00').toISOString());
  });

  it('uses today when the block day is today and the time is still ahead', () => {
    const next = nextTimeInBlock(tuesdays, {
      from: et('2026-12-08T09:00:00'),
      durationMinutes: 30,
      preferredStartMinutes: 15 * 60,
    });
    expect(next?.toISOString()).toBe(et('2026-12-08T15:00:00').toISOString());
  });

  it('moves to next week when today’s time has passed', () => {
    const next = nextTimeInBlock(tuesdays, {
      from: et('2026-12-08T16:00:00'),
      durationMinutes: 30,
      preferredStartMinutes: 15 * 60,
    });
    expect(next?.toISOString()).toBe(et('2026-12-15T15:00:00').toISOString());
  });

  it('skips dates the student is already booked', () => {
    const next = nextTimeInBlock(tuesdays, {
      from: et('2026-12-05T12:00:00'),
      durationMinutes: 30,
      skipDates: new Set(['2026-12-08']),
    });
    expect(next?.toISOString()).toBe(et('2026-12-15T11:00:00').toISOString());
  });

  it('keeps the wall-clock time across the DST change', () => {
    // Saturday before the 2026-11-01 fall-back; the Tuesday after is EST.
    const next = nextTimeInBlock(tuesdays, {
      from: et('2026-10-31T12:00:00', '-04:00'),
      durationMinutes: 30,
      preferredStartMinutes: 16 * 60,
    });
    expect(next?.toISOString()).toBe(et('2026-11-03T16:00:00').toISOString());
  });

  it('only offers a one-off block’s own date', () => {
    const oneOff = { ...tuesdays, onDate: '2026-12-15' };
    const next = nextTimeInBlock(oneOff, {
      from: et('2026-12-05T12:00:00'),
      durationMinutes: 30,
    });
    expect(next?.toISOString()).toBe(et('2026-12-15T11:00:00').toISOString());
  });

  it('is undefined once a one-off block’s date has passed', () => {
    const oneOff = { ...tuesdays, onDate: '2026-12-01' };
    expect(
      nextTimeInBlock(oneOff, {
        from: et('2026-12-05T12:00:00'),
        durationMinutes: 30,
      })
    ).toBeUndefined();
  });
});

describe('snapToBlock', () => {
  it('keeps the chosen time of day and moves to the block’s next day', () => {
    const snapped = snapToBlock(et('2026-12-05T12:00:00'), tuesdays, {
      durationMinutes: 30,
      now: et('2026-12-05T10:00:00'),
    });
    expect(snapped?.toISOString()).toBe(et('2026-12-08T12:00:00').toISOString());
  });

  it('never lands in the past', () => {
    const snapped = snapToBlock(et('2026-11-24T12:00:00'), tuesdays, {
      durationMinutes: 30,
      now: et('2026-12-05T10:00:00'),
    });
    expect(snapped?.toISOString()).toBe(et('2026-12-08T12:00:00').toISOString());
  });

  it('uses the block start when the chosen time is outside the window', () => {
    const snapped = snapToBlock(et('2026-12-05T08:00:00'), tuesdays, {
      durationMinutes: 30,
      now: et('2026-12-05T07:00:00'),
    });
    expect(snapped?.toISOString()).toBe(et('2026-12-08T11:00:00').toISOString());
  });
});

describe('startOfZonedDay', () => {
  it('is ET midnight, not UTC midnight', () => {
    expect(startOfZonedDay(et('2026-12-05T22:30:00')).toISOString()).toBe(
      et('2026-12-05T00:00:00').toISOString()
    );
  });
});

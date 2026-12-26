import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  findByRoomInRange: vi.fn(),
  findRoom: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  CalendarEventRepository: { findByRoomInRange: mocks.findByRoomInRange },
  RoomRepository: { findById: mocks.findRoom },
}));

import { assertRoomCanBeBooked, assertRoomIsFree, findConflictsForWindow } from './room-conflict.utility';

const AT = new Date('2026-11-03T21:00:00Z');

/** A lesson already holding Spruce for the hour starting at AT. */
const spruceLesson = {
  id: 'evt-held',
  title: 'Music Lesson',
  type: 'lesson',
  room: 'spruce',
  startDateTime: AT,
  endDateTime: new Date(AT.getTime() + 60 * 60_000),
  sourceRef: 'lessons/held',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findByRoomInRange.mockResolvedValue([]);
  mocks.findRoom.mockResolvedValue({ id: 'spruce', name: 'Big Room', active: true });
});

describe('findConflictsForWindow', () => {
  it('reads the room the window names', async () => {
    mocks.findByRoomInRange.mockResolvedValue([spruceLesson]);

    const conflicts = await findConflictsForWindow({
      room: 'spruce',
      scheduledAt: AT,
      durationMinutes: 30,
    });

    expect(mocks.findByRoomInRange).toHaveBeenCalledWith(
      'spruce',
      AT,
      new Date(AT.getTime() + 30 * 60_000)
    );
    expect(conflicts).toHaveLength(1);
  });

  it('ignores the booking\'s own event', async () => {
    mocks.findByRoomInRange.mockResolvedValue([spruceLesson]);

    const conflicts = await findConflictsForWindow({
      room: 'spruce',
      scheduledAt: AT,
      durationMinutes: 60,
      excludeSourceRef: 'lessons/held',
    });

    expect(conflicts).toEqual([]);
  });
});

describe('assertRoomIsFree', () => {
  it('refuses a window whose room is taken', async () => {
    mocks.findByRoomInRange.mockResolvedValue([spruceLesson]);

    await expect(
      assertRoomIsFree([{ room: 'spruce', scheduledAt: AT, durationMinutes: 60 }])
    ).rejects.toMatchObject({
      code: 'failed-precondition',
      message: expect.stringContaining('Big Room is already taken'),
    });
  });

  it('lets a free window through', async () => {
    await expect(
      assertRoomIsFree([{ room: 'spruce', scheduledAt: AT, durationMinutes: 60 }])
    ).resolves.toBeUndefined();
  });
});

describe('assertRoomCanBeBooked', () => {
  it('allows a room in use, and no room at all', async () => {
    await expect(assertRoomCanBeBooked('spruce')).resolves.toBeUndefined();
    await expect(assertRoomCanBeBooked(null)).resolves.toBeUndefined();
  });

  it('refuses a room that does not exist', async () => {
    mocks.findRoom.mockResolvedValue(undefined);
    await expect(assertRoomCanBeBooked('nope')).rejects.toMatchObject({
      code: 'invalid-argument',
    });
  });

  it('refuses a retired room, unless the record already has it', async () => {
    mocks.findRoom.mockResolvedValue({ id: 'r-1', name: 'Barn', active: false });
    await expect(assertRoomCanBeBooked('r-1')).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    await expect(assertRoomCanBeBooked('r-1', 'spruce')).rejects.toBeDefined();
    await expect(assertRoomCanBeBooked('r-1', 'r-1')).resolves.toBeUndefined();
  });
});

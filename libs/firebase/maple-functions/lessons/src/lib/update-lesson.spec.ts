/**
 * Moving a lesson saved before rooms existed (#156). It has no `room`, but the
 * calendar holds it in Spruce, so a reschedule must be checked against Spruce.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  assertRoomIsFree: vi.fn(),
  resolveLessonBlock: vi.fn(),
  findBlocks: vi.fn(),
  findById: vi.fn(),
  update: vi.fn(),
}));

vi.mock('@maple/firebase/functions', () => ({
  assertRoomCanBeBooked: vi.fn(),
  Role: { Admin: 'admin', LessonTeacher: 'lesson-teacher' },
  createRoleFunction: <Req, Res>(
    handler: (data: Req, ctx: unknown) => Promise<Res>,
  ) => handler,
  assertCanManageLesson: vi.fn(),
  assertRoomIsFree: mocks.assertRoomIsFree,
  resolveLessonBlock: mocks.resolveLessonBlock,
  throwNotFound: (entity: string, id: string) => {
    throw new Error(`${entity} ${id} not found`);
  },
}));

vi.mock('@maple/firebase/database', () => ({
  LessonBlockRepository: { findAll: mocks.findBlocks },
  LessonRepository: { findById: mocks.findById, update: mocks.update },
  LessonScheduledChargeRepository: { findAll: vi.fn().mockResolvedValue([]) },
}));

import { updateLesson } from './update-lesson';

const handler = updateLesson as unknown as (
  data: Record<string, unknown>,
  ctx: unknown,
) => Promise<unknown>;

/** No `room` key at all — the shape of a lesson written before rooms. */
const preRoomLesson = {
  id: 'lesson-old',
  studentId: 'stu-1',
  teacherId: 'teacher-1',
  scheduledAt: new Date('2026-11-03T21:00:00Z'),
  durationMinutes: 30,
  blockId: null,
  status: 'scheduled',
  createdAt: new Date('2025-01-01T00:00:00Z'),
  updatedAt: new Date('2025-01-01T00:00:00Z'),
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.assertRoomIsFree.mockResolvedValue(undefined);
  mocks.findBlocks.mockResolvedValue([]);
  mocks.findById.mockResolvedValue(preRoomLesson);
  mocks.update.mockImplementation(async (u: object) => ({
    ...preRoomLesson,
    ...u,
  }));
});

describe('updateLesson room', () => {
  it('checks a reschedule of a lesson with no room against Spruce', async () => {
    const to = '2026-11-03T22:00:00.000Z';

    await handler({ id: 'lesson-old', scheduledAt: to }, {});

    expect(mocks.assertRoomIsFree).toHaveBeenCalledWith([
      {
        room: 'spruce',
        scheduledAt: new Date(to),
        durationMinutes: 30,
        excludeSourceRef: 'lessons/lesson-old',
      },
    ]);
  });

  it('does not re-check a notes edit', async () => {
    await handler({ id: 'lesson-old', notes: 'ran long' }, {});

    expect(mocks.assertRoomIsFree).not.toHaveBeenCalled();
  });
});

describe('updateLesson held online (#210)', () => {
  it('does not check the room when an online lesson moves', async () => {
    mocks.findById.mockResolvedValue({ ...preRoomLesson, virtual: true });

    await handler({ id: 'lesson-old', scheduledAt: '2026-11-03T22:00:00.000Z' }, {});

    expect(mocks.assertRoomIsFree).not.toHaveBeenCalled();
  });

  it('does not check the room when a lesson goes online', async () => {
    await handler({ id: 'lesson-old', virtual: true }, {});

    expect(mocks.assertRoomIsFree).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalledWith({ id: 'lesson-old', virtual: true });
  });

  it('checks the room when an online lesson comes back in person', async () => {
    mocks.findById.mockResolvedValue({ ...preRoomLesson, virtual: true });

    await handler({ id: 'lesson-old', virtual: false }, {});

    expect(mocks.assertRoomIsFree).toHaveBeenCalledWith([
      expect.objectContaining({ room: 'spruce', excludeSourceRef: 'lessons/lesson-old' }),
    ]);
  });

  it('moves an online lesson to any time, whatever its old block covers', async () => {
    mocks.findById.mockResolvedValue({
      ...preRoomLesson,
      virtual: true,
      blockId: 'blk-tue',
    });
    mocks.resolveLessonBlock.mockRejectedValue(new Error('outside the block'));

    await handler({ id: 'lesson-old', scheduledAt: '2026-11-05T02:00:00.000Z' }, {});

    expect(mocks.update).toHaveBeenCalled();
  });

  it('puts a lesson coming back in person into a block that covers it', async () => {
    mocks.findById.mockResolvedValue({ ...preRoomLesson, virtual: true });
    // Nov 3 2026 is a Tuesday; 21:00Z is 4:00 PM at the studio.
    mocks.findBlocks.mockResolvedValue([
      {
        id: 'blk-tue',
        teacherId: 'teacher-1',
        dayOfWeek: 2,
        startMinutes: 15 * 60,
        endMinutes: 18 * 60,
      },
    ]);

    await handler({ id: 'lesson-old', virtual: false }, {});

    expect(mocks.update).toHaveBeenCalledWith({
      id: 'lesson-old',
      virtual: false,
      blockId: 'blk-tue',
    });
  });

  it('leaves it needing a block when none covers its time', async () => {
    mocks.findById.mockResolvedValue({
      ...preRoomLesson,
      virtual: true,
      blockId: 'blk-gone',
    });

    await handler({ id: 'lesson-old', virtual: false }, {});

    expect(mocks.update).toHaveBeenCalledWith({
      id: 'lesson-old',
      virtual: false,
      blockId: null,
    });
  });

  it('ignores an attempt to set why the studio cancelled', async () => {
    await handler({ id: 'lesson-old', notes: 'x', cancelledFor: 'weather' }, {});

    expect(mocks.update).toHaveBeenCalledWith({ id: 'lesson-old', notes: 'x' });
  });
});

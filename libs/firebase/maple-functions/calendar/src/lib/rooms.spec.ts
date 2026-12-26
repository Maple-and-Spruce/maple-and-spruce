import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILT_IN_ROOM, type Room } from '@maple/ts/domain';

const mocks = vi.hoisted(() => ({
  findAll: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  findByRoomInRange: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  RoomRepository: {
    findAll: mocks.findAll,
    create: mocks.create,
    update: mocks.update,
  },
  CalendarEventRepository: { findByRoomInRange: mocks.findByRoomInRange },
}));

vi.mock('@maple/firebase/functions', () => {
  const fail = (code: string) => (message: unknown) => {
    throw Object.assign(new Error(String(message)), { code });
  };
  return {
    throwAlreadyExists: fail('already-exists'),
    throwFailedPrecondition: fail('failed-precondition'),
    throwInvalidArgument: fail('invalid-argument'),
    throwNotFound: fail('not-found'),
    throwValidationError: fail('validation'),
  };
});

import { createRoom } from './create-room';
import { getRooms } from './get-rooms';
import { updateRoom } from './update-room';

const barn: Room = { ...BUILT_IN_ROOM, id: 'r-1', name: 'Barn' };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findAll.mockResolvedValue([BUILT_IN_ROOM, barn]);
  mocks.findByRoomInRange.mockResolvedValue([]);
  mocks.create.mockImplementation(async (input) => ({ ...barn, id: 'r-2', ...input }));
  mocks.update.mockImplementation(async (input) => ({ ...barn, ...input }));
});

it('lists every room', async () => {
  expect(await getRooms({})).toEqual({ rooms: [BUILT_IN_ROOM, barn] });
});

describe('createRoom', () => {
  it('saves the name without outer spaces', async () => {
    await createRoom({ name: ' Loft ' });
    expect(mocks.create).toHaveBeenCalledWith({ name: 'Loft' });
  });

  it('refuses a blank name and one already used', async () => {
    await expect(createRoom({ name: ' ' })).rejects.toMatchObject({ code: 'validation' });
    await expect(createRoom({ name: 'barn' })).rejects.toMatchObject({ code: 'already-exists' });
    expect(mocks.create).not.toHaveBeenCalled();
  });
});

describe('updateRoom', () => {
  it('renames a room, including to its own name in another case', async () => {
    await updateRoom({ id: 'r-1', name: 'BARN' });
    expect(mocks.update).toHaveBeenCalledWith({ id: 'r-1', name: 'BARN', active: undefined });
  });

  it('refuses a name another room has, a blank name, and an unknown room', async () => {
    await expect(updateRoom({ id: 'r-1', name: 'spruce room' })).rejects.toMatchObject({
      code: 'already-exists',
    });
    await expect(updateRoom({ id: 'r-1', name: '' })).rejects.toMatchObject({ code: 'validation' });
    await expect(updateRoom({ id: 'nope', name: 'X' })).rejects.toMatchObject({ code: 'not-found' });
    await expect(updateRoom({ id: '' })).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('retires a room with nothing coming up', async () => {
    await updateRoom({ id: 'r-1', active: false });
    expect(mocks.update).toHaveBeenCalledWith({ id: 'r-1', name: undefined, active: false });
  });

  it('refuses to retire a room with bookings, or the lesson default', async () => {
    mocks.findByRoomInRange.mockResolvedValue([{}, {}]);
    await expect(updateRoom({ id: 'r-1', active: false })).rejects.toMatchObject({
      code: 'failed-precondition',
      message: expect.stringContaining('2 upcoming bookings'),
    });
    await expect(updateRoom({ id: 'spruce', active: false })).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('brings a retired room back without looking at its bookings', async () => {
    mocks.findAll.mockResolvedValue([BUILT_IN_ROOM, { ...barn, active: false }]);
    await updateRoom({ id: 'r-1', active: true });
    expect(mocks.findByRoomInRange).not.toHaveBeenCalled();
    expect(mocks.update).toHaveBeenCalled();
  });
});

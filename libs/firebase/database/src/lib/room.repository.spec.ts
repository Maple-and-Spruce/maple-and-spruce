import { beforeEach, describe, expect, it, vi } from 'vitest';

/** An in-memory `rooms` collection. */
const store = vi.hoisted(() => new Map<string, Record<string, unknown>>());

vi.mock('./utilities/database.config', () => {
  const snap = (id: string) => ({
    id,
    exists: store.has(id),
    data: () => store.get(id),
  });
  return {
    toDate: (v: unknown) => v as Date,
    db: {
      collection: () => ({
        get: async () => ({ docs: [...store.keys()].map(snap) }),
        doc: (id = 'new-room') => ({
          id,
          get: async () => snap(id),
          set: async (data: Record<string, unknown>) => void store.set(id, data),
        }),
      }),
    },
  };
});

import { RoomRepository } from './room.repository';

beforeEach(() => store.clear());

describe('RoomRepository', () => {
  it('has the Spruce Room before anything is stored', async () => {
    expect(await RoomRepository.findAll()).toMatchObject([
      { id: 'spruce', name: 'Spruce Room', active: true },
    ]);
    expect(await RoomRepository.findById('spruce')).toMatchObject({ name: 'Spruce Room' });
    expect(await RoomRepository.findById('nope')).toBeUndefined();
  });

  it('adds a room beside it', async () => {
    const room = await RoomRepository.create({ name: 'Barn' });
    expect(room).toMatchObject({ id: 'new-room', name: 'Barn', active: true });
    expect((await RoomRepository.findAll()).map((r) => r.name)).toEqual(['Spruce Room', 'Barn']);
    expect(await RoomRepository.findById('new-room')).toEqual(room);
  });

  it('renames the Spruce Room, which then appears once', async () => {
    await RoomRepository.update({ id: 'spruce', name: 'Big Room' });
    expect(await RoomRepository.findAll()).toMatchObject([
      { id: 'spruce', name: 'Big Room', active: true },
    ]);
  });

  it('retires a room without losing its name', async () => {
    await RoomRepository.create({ name: 'Barn' });
    await RoomRepository.update({ id: 'new-room', active: false });
    expect(await RoomRepository.findById('new-room')).toMatchObject({
      name: 'Barn',
      active: false,
    });
  });

  it('updates nothing for a room that does not exist', async () => {
    expect(await RoomRepository.update({ id: 'nope', name: 'X' })).toBeUndefined();
    expect(store.size).toBe(0);
  });
});

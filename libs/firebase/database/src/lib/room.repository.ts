/**
 * Room Repository
 *
 * The studio's bookable rooms. The Spruce Room was in use before rooms were
 * stored, so it is always in the list, with or without a document of its own.
 */
import {
  BUILT_IN_ROOM,
  sortRooms,
  type CreateRoomInput,
  type Room,
  type RoomId,
  type UpdateRoomInput,
} from '@maple/ts/domain';
import { db, toDate } from './utilities/database.config';

const COLLECTION = 'rooms';

function docToRoom(
  doc: FirebaseFirestore.DocumentSnapshot
): Room | undefined {
  if (!doc.exists) return undefined;
  const data = doc.data()!;
  return {
    id: doc.id,
    name: data['name'],
    active: data['active'] ?? true,
    createdAt: toDate(data['createdAt']),
    updatedAt: toDate(data['updatedAt']),
  };
}

export const RoomRepository = {
  /** Every room, retired ones included. */
  async findAll(): Promise<Room[]> {
    const snapshot = await db.collection(COLLECTION).get();
    const stored = snapshot.docs
      .map(docToRoom)
      .filter((r): r is Room => r !== undefined);
    return sortRooms(
      stored.some((r) => r.id === BUILT_IN_ROOM.id)
        ? stored
        : [BUILT_IN_ROOM, ...stored]
    );
  },

  async findById(id: RoomId): Promise<Room | undefined> {
    const room = docToRoom(await db.collection(COLLECTION).doc(id).get());
    return room ?? (id === BUILT_IN_ROOM.id ? BUILT_IN_ROOM : undefined);
  },

  async create(input: CreateRoomInput): Promise<Room> {
    const ref = db.collection(COLLECTION).doc();
    const now = new Date();
    const data = { name: input.name, active: true, createdAt: now, updatedAt: now };
    await ref.set(data);
    return { id: ref.id, ...data };
  },

  /** Writes the whole room, since the Spruce Room may have no document yet. */
  async update({ id, ...changes }: UpdateRoomInput): Promise<Room | undefined> {
    const existing = await this.findById(id);
    if (!existing) return undefined;
    const data = {
      name: changes.name ?? existing.name,
      active: changes.active ?? existing.active,
      createdAt: existing.createdAt,
      updatedAt: new Date(),
    };
    await db.collection(COLLECTION).doc(id).set(data);
    return { id, ...data };
  },
};

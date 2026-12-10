/**
 * Artist Repository
 *
 * Handles all Firestore operations for artists.
 * All database access should go through this repository.
 */
import { db } from './utilities/database.config';
import type {
  Artist,
  CreateArtistInput,
  UpdateArtistInput,
  ArtistStatus,
} from '@maple/ts/domain';

const COLLECTION = 'artists';

/**
 * Convert Firestore document to Artist
 */
function docToArtist(
  doc: FirebaseFirestore.DocumentSnapshot
): Artist | undefined {
  if (!doc.exists) {
    return undefined;
  }

  const data = doc.data()!;
  return {
    id: doc.id,
    name: data.name,
    // A callable sends an omitted field as null, so an artist added without an
    // email or split is stored with nulls. Read them back as not set: a null
    // split must not pass for a 0% one.
    email: data.email ?? undefined,
    phone: data.phone ?? undefined,
    defaultCommissionRate: data.defaultCommissionRate ?? undefined,
    status: data.status,
    notes: data.notes,
    photoUrl: data.photoUrl,
    webflowItemId: data.webflowItemId,
    // Written by create/update (which spread the input) but dropped here until
    // legacy #843 — so the "don't auto-publish" checkbox read back unticked, and the
    // next save silently re-enabled publishing.
    preventAutoPublish: data.preventAutoPublish,
    codeLetter: data.codeLetter,
    payoutMethod: data.payoutMethod,
    payoutDetails: data.payoutDetails,
    createdAt: data.createdAt?.toDate() ?? new Date(),
    updatedAt: data.updatedAt?.toDate() ?? new Date(),
  };
}

/**
 * Artist Repository - handles all Firestore operations for artists
 */
export const ArtistRepository = {
  /**
   * Find all artists, optionally filtered by status
   */
  async findAll(filters?: { status?: ArtistStatus }): Promise<Artist[]> {
    let query: FirebaseFirestore.Query = db.collection(COLLECTION);

    if (filters?.status) {
      query = query.where('status', '==', filters.status);
    }

    query = query.orderBy('name', 'asc');

    const snapshot = await query.get();
    return snapshot.docs
      .map((doc) => docToArtist(doc))
      .filter((a): a is Artist => a !== undefined);
  },

  /**
   * Find an artist by ID
   */
  async findById(id: string): Promise<Artist | undefined> {
    const doc = await db.collection(COLLECTION).doc(id).get();
    return docToArtist(doc);
  },

  /**
   * Find an artist by email
   */
  async findByEmail(email: string): Promise<Artist | undefined> {
    const snapshot = await db
      .collection(COLLECTION)
      .where('email', '==', email)
      .limit(1)
      .get();

    if (snapshot.empty) {
      return undefined;
    }

    return docToArtist(snapshot.docs[0]);
  },

  /**
   * Find the artist whose register codes start with `letter` (#381).
   * Letters are stored upper case, so the lookup upper-cases too.
   */
  async findByCodeLetter(letter: string): Promise<Artist | undefined> {
    const snapshot = await db
      .collection(COLLECTION)
      .where('codeLetter', '==', letter.trim().toUpperCase())
      .limit(1)
      .get();

    if (snapshot.empty) {
      return undefined;
    }

    return docToArtist(snapshot.docs[0]);
  },

  /**
   * Create a new artist
   */
  async create(input: CreateArtistInput): Promise<Artist> {
    const docRef = db.collection(COLLECTION).doc();
    const now = new Date();

    const data = {
      ...input,
      createdAt: now,
      updatedAt: now,
    };

    await docRef.set(data);

    return {
      id: docRef.id,
      ...data,
    };
  },

  /**
   * Update an existing artist
   */
  async update(input: UpdateArtistInput): Promise<Artist> {
    const { id, ...updates } = input;
    const docRef = db.collection(COLLECTION).doc(id);

    const dataWithTimestamp = {
      ...updates,
      updatedAt: new Date(),
    };

    await docRef.update(dataWithTimestamp);

    const updated = await docRef.get();
    const artist = docToArtist(updated);

    if (!artist) {
      throw new Error(`Artist ${id} not found after update`);
    }

    return artist;
  },

  /**
   * Delete an artist
   * Note: In production, prefer deactivating artists instead of deleting
   * to preserve historical records.
   */
  async delete(id: string): Promise<void> {
    await db.collection(COLLECTION).doc(id).delete();
  },

  /**
   * Mark an artist as inactive
   */
  async deactivate(id: string): Promise<Artist> {
    return this.update({
      id,
      status: 'inactive',
    });
  },

  /**
   * Mark an artist as active
   */
  async activate(id: string): Promise<Artist> {
    return this.update({
      id,
      status: 'active',
    });
  },

  /**
   * Update the Webflow item ID for an artist.
   * Called after syncing to Webflow CMS.
   *
   * Note: This does NOT update the updatedAt timestamp to avoid
   * triggering another Webflow sync (infinite loop prevention).
   */
  async updateWebflowItemId(
    id: string,
    webflowItemId: string
  ): Promise<void> {
    const docRef = db.collection(COLLECTION).doc(id);
    // Only update webflowItemId, don't touch updatedAt to avoid re-triggering sync
    await docRef.update({ webflowItemId });
  },
};

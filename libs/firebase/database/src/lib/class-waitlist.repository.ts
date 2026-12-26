/**
 * Class Waitlist Repository
 *
 * Stored as a subcollection of the parent class
 * (`classes/{classId}/waitlist/{emailKey}`) so entries are auto-cleaned
 * if the class is deleted, and per-class queries scope naturally.
 *
 * The doc id is `emailKey(email)` — a lowercased, trimmed form of the
 * address. Signing up again while still waiting changes nothing.
 *
 * Entries outlive the wait. Someone told that a spot opened is stamped
 * `notifiedAt` rather than deleted, because the signup still says what kind
 * of class they want (`waitlist-follow-up.ts`). "The waitlist" everywhere
 * else means the entries still waiting, which is what `findByClassId` and
 * `countsByClass` return.
 */
import { FieldValue } from 'firebase-admin/firestore';
import { getDb, toDate } from './utilities/database.config';
import { isWaiting } from '@maple/ts/domain';
import type { ClassWaitlistEntry } from '@maple/ts/domain';

const PARENT_COLLECTION = 'classes';
const SUBCOLLECTION = 'waitlist';

/**
 * Normalize an email into a Firestore-safe document id. Lowercased + trimmed
 * makes signups idempotent regardless of how the user typed their address.
 */
export function emailKey(email: string): string {
  return email.trim().toLowerCase();
}

function waitlistRef(
  classId: string
): FirebaseFirestore.CollectionReference {
  return getDb()
    .collection(PARENT_COLLECTION)
    .doc(classId)
    .collection(SUBCOLLECTION);
}

/**
 * The class a `waitlist` collection-group doc belongs to, or undefined when it
 * is a Music Together section's: both keep a subcollection of that name.
 */
function parentClassId(
  doc: FirebaseFirestore.QueryDocumentSnapshot
): string | undefined {
  const parent = doc.ref.parent.parent;
  return parent?.parent.id === PARENT_COLLECTION ? parent.id : undefined;
}

function docToEntry(
  classId: string,
  doc: FirebaseFirestore.DocumentSnapshot
): ClassWaitlistEntry | undefined {
  if (!doc.exists) return undefined;
  const data = doc.data()!;
  return {
    id: doc.id,
    classId,
    email: data.email,
    slotStart: data.slotStart ? toDate(data.slotStart) : undefined,
    createdAt: toDate(data.createdAt),
    notifiedAt: data.notifiedAt ? toDate(data.notifiedAt) : undefined,
    followedUpAt: data.followedUpAt ? toDate(data.followedUpAt) : undefined,
  };
}

/** Doc id for an entry: the email, plus the hour when waiting on one hour. */
export function waitlistEntryId(email: string, slotStart?: Date): string {
  return slotStart ? `${emailKey(email)}__${slotStart.getTime()}` : emailKey(email);
}

export const ClassWaitlistRepository = {
  /**
   * Idempotent signup. If the email is already waiting, returns
   * `created: false` and preserves the original `createdAt`. Someone who was
   * already told about a spot and joins again starts a fresh entry.
   */
  async add(input: {
    classId: string;
    email: string;
    slotStart?: Date;
  }): Promise<{ entry: ClassWaitlistEntry; created: boolean }> {
    const id = waitlistEntryId(input.email, input.slotStart);
    const ref = waitlistRef(input.classId).doc(id);
    const existing = await ref.get();
    const current = docToEntry(input.classId, existing);
    if (current && isWaiting(current)) {
      return { entry: current, created: false };
    }
    const createdAt = new Date();
    await ref.set({
      email: input.email.trim(),
      ...(input.slotStart ? { slotStart: input.slotStart } : {}),
      createdAt,
    });
    return {
      entry: {
        id,
        classId: input.classId,
        email: input.email.trim(),
        slotStart: input.slotStart,
        createdAt,
      },
      created: true,
    };
  },

  /** Everyone still waiting on this class. */
  async findByClassId(classId: string): Promise<ClassWaitlistEntry[]> {
    const snapshot = await waitlistRef(classId).get();
    return snapshot.docs
      .map((doc) => docToEntry(classId, doc))
      .filter((e): e is ClassWaitlistEntry => e !== undefined && isWaiting(e));
  },

  /**
   * Every class waitlist signup, waiting or not, across all classes. Read by
   * the follow-up, which decides who is worth emailing.
   */
  async findAllSignups(): Promise<ClassWaitlistEntry[]> {
    const snapshot = await getDb().collectionGroup(SUBCOLLECTION).get();
    const entries: ClassWaitlistEntry[] = [];
    for (const doc of snapshot.docs) {
      const classId = parentClassId(doc);
      const entry = classId ? docToEntry(classId, doc) : undefined;
      if (entry) entries.push(entry);
    }
    return entries;
  },

  /**
   * Waitlist counts for every class in one pass, as a `classId -> count` map
   * (classes with no waitlist are simply absent). Powers the classes-list
   * "Waitlist" column so the admin doesn't have to open each roster.
   *
   * Uses a `waitlist` collection-group scan. The Music Together waitlist also
   * lives in a `waitlist` subcollection, so we must keep only entries whose
   * grandparent is the top-level `classes` collection — otherwise MT signups
   * would leak in under a sectionId masquerading as a classId.
   */
  async countsByClass(): Promise<Record<string, number>> {
    const snapshot = await getDb().collectionGroup(SUBCOLLECTION).get();
    const counts: Record<string, number> = {};
    for (const doc of snapshot.docs) {
      const classId = parentClassId(doc);
      // Told about a spot already: no longer waiting.
      if (!classId || doc.data()['notifiedAt']) continue;
      counts[classId] = (counts[classId] ?? 0) + 1;
    }
    return counts;
  },

  /**
   * Record that these people were emailed about an open spot, so the next
   * cancellation does not email them again. The signups are kept.
   */
  async markNotified(classId: string, ids: string[], at: Date): Promise<void> {
    if (ids.length === 0) return;
    const batch = getDb().batch();
    ids.forEach((id) =>
      batch.update(waitlistRef(classId).doc(id), { notifiedAt: at })
    );
    await batch.commit();
  },

  /**
   * Claim one person's signups for their follow-up email. All of them or
   * none, in a transaction: two people pressing Send at once must not email
   * anyone twice. False means someone else has them.
   */
  async claimFollowUp(
    signups: ReadonlyArray<Pick<ClassWaitlistEntry, 'classId' | 'id'>>,
    at: Date
  ): Promise<boolean> {
    if (signups.length === 0) return false;
    const refs = signups.map((s) => waitlistRef(s.classId).doc(s.id));
    return getDb().runTransaction(async (tx) => {
      const docs = await tx.getAll(...refs);
      if (docs.some((d) => !d.exists || d.data()?.['followedUpAt'])) return false;
      refs.forEach((ref) => tx.update(ref, { followedUpAt: at }));
      return true;
    });
  },

  /** Undo a claim whose email could not be queued, so it can be retried. */
  async releaseFollowUp(
    signups: ReadonlyArray<Pick<ClassWaitlistEntry, 'classId' | 'id'>>
  ): Promise<void> {
    const batch = getDb().batch();
    signups.forEach((s) =>
      batch.update(waitlistRef(s.classId).doc(s.id), {
        followedUpAt: FieldValue.delete(),
      })
    );
    await batch.commit();
  },

  /** Delete every entry for a class. Used when the class no longer exists. */
  async clearByClassId(classId: string): Promise<void> {
    const snapshot = await waitlistRef(classId).get();
    if (snapshot.empty) return;
    const batch = getDb().batch();
    snapshot.docs.forEach((doc) => batch.delete(doc.ref));
    await batch.commit();
  },
};

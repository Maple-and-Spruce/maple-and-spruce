/**
 * Lesson Scheduled Charge Repository (#81)
 *
 * Deliberately mirrors `MusicTogetherScheduledChargeRepository`. The lease, the
 * stable idempotency key and the cancel guard are what make "charge at most
 * once" true rather than hoped for, and that trio is already proven on the MT
 * installment path — a second, subtly different implementation would mean
 * re-earning that confidence with real money.
 */
import { FieldValue } from 'firebase-admin/firestore';
import { db, getDb, toDate } from './utilities/database.config';
import {
  lessonChargeIdempotencyKey,
  replaceCoveredLesson,
  retryIdempotencyKey,
  type CreateLessonScheduledChargeInput,
  type LessonChargeFailure,
  type LessonChargeStatus,
  type LessonScheduledCharge,
} from '@maple/ts/domain';
import { isAlreadyExists } from './utilities/already-exists';

const COLLECTION = 'lessonScheduledCharges';

function docToCharge(
  doc: FirebaseFirestore.DocumentSnapshot
): LessonScheduledCharge | undefined {
  if (!doc.exists) return undefined;
  const data = doc.data()!;
  return {
    id: doc.id,
    studentId: data.studentId,
    ruleId: data.ruleId,
    lessonIds: data.lessonIds ?? [],
    amountCents: data.amountCents,
    dueAt: toDate(data.dueAt),
    status: data.status,
    idempotencyKey: data.idempotencyKey,
    squarePaymentId: data.squarePaymentId,
    source: data.source,
    chargedByUid: data.chargedByUid,
    note: data.note,
    lastError: data.lastError,
    failure: data.failure,
    retries: data.retries,
    waivedReason: data.waivedReason,
    waivedByUid: data.waivedByUid,
    resolvedAt: data.resolvedAt ? toDate(data.resolvedAt) : undefined,
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

function stripUndefined<T extends Record<string, unknown>>(value: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = v;
  return out as T;
}

/**
 * Move a charge to a terminal status, in a transaction.
 *
 * Guarded on `scheduled` rather than read-then-write: the charge job could
 * claim the lease between an admin's read and their click. Returns undefined
 * when the charge is no longer `scheduled` — a charge that is charging, paid or
 * failed must not be silently rewritten, because the money has either moved or
 * someone needs to see why it did not.
 */
async function tryTerminate(
  id: string,
  status: Extract<LessonChargeStatus, 'waived' | 'cancelled'>,
  extra: Partial<LessonScheduledCharge> = {}
): Promise<LessonScheduledCharge | undefined> {
  const database = getDb();
  const docRef = database.collection(COLLECTION).doc(id);
  const won = await database.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    // `failed` is stoppable too: since a failed charge now holds its lessons
    // (#102), waiving or cancelling it is the only way to release them when
    // the studio decides not to collect after all.
    const current = snap.data()?.status;
    if (!snap.exists || (current !== 'scheduled' && current !== 'failed')) {
      return false;
    }
    tx.update(docRef, {
      ...extra,
      status,
      resolvedAt: new Date(),
      updatedAt: new Date(),
    });
    return true;
  });
  return won ? LessonScheduledChargeRepository.findById(id) : undefined;
}

export const LessonScheduledChargeRepository = {
  /** A student's charges, read as part of the caller's transaction. */
  async findByStudentInTransaction(
    tx: FirebaseFirestore.Transaction,
    studentId: string
  ): Promise<LessonScheduledCharge[]> {
    const snapshot = await tx.get(
      getDb().collection(COLLECTION).where('studentId', '==', studentId)
    );
    return snapshot.docs
      .map((doc) => docToCharge(doc))
      .filter((c): c is LessonScheduledCharge => c !== undefined);
  },

  /**
   * Create a planned charge at its deterministic id, or report that it is
   * already there. A collision is the expected outcome of re-planning, so it
   * returns null rather than throwing.
   */
  async createIfAbsent(
    input: CreateLessonScheduledChargeInput
  ): Promise<LessonScheduledCharge | null> {
    const now = new Date();
    const { id, ...rest } = input;
    const payload = stripUndefined({
      ...rest,
      status: input.status ?? 'scheduled',
      idempotencyKey: lessonChargeIdempotencyKey(id),
      createdAt: now,
      updatedAt: now,
    });

    try {
      await db.collection(COLLECTION).doc(id).create(payload);
    } catch (err) {
      if (isAlreadyExists(err)) {
        return null;
      }
      throw err;
    }

    return { id, ...payload } as LessonScheduledCharge;
  },

  async findById(id: string): Promise<LessonScheduledCharge | undefined> {
    return docToCharge(await db.collection(COLLECTION).doc(id).get());
  },

  async findAll(
    filters: { studentId?: string; status?: LessonScheduledCharge['status'] } = {}
  ): Promise<LessonScheduledCharge[]> {
    // Both filters are pushed into the query rather than applied in memory:
    // the daily billing job asks for `scheduled` charges, and every charge ever
    // taken stays in this collection forever. Filtering after the read would
    // make that job's cost grow with the studio's whole billing history.
    //
    // The sort stays in memory on purpose — an `orderBy` on a third field would
    // widen every index here for a result set that is small once filtered.
    let query: FirebaseFirestore.Query = db.collection(COLLECTION);
    if (filters.studentId) {
      query = query.where('studentId', '==', filters.studentId);
    }
    if (filters.status) {
      query = query.where('status', '==', filters.status);
    }
    const snapshot = await query.get();
    return snapshot.docs
      .map(docToCharge)
      .filter((c): c is LessonScheduledCharge => c !== undefined)
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());
  },

  /**
   * Claim a charge for processing: `scheduled → charging`, in a transaction.
   *
   * This is the first of the three overcharge defences — two overlapping runs
   * cannot both take one charge, because only one wins the transaction.
   */
  async tryClaimLease(id: string): Promise<boolean> {
    const database = getDb();
    const docRef = database.collection(COLLECTION).doc(id);
    return database.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      if (!snap.exists || snap.data()?.status !== 'scheduled') return false;
      tx.update(docRef, { status: 'charging', updatedAt: new Date() });
      return true;
    });
  },

  /**
   * Re-claim a charge that failed, so a human can retry it: `failed → charging`.
   *
   * Deliberately narrower than `tryClaimLease` — only a `failed` charge may be
   * retried, and only one retry can be in flight, because the transaction lets
   * exactly one caller through. Nothing automatic ever calls this: a failed
   * charge waits for someone to decide it is worth trying again.
   *
   * Resolves to the idempotency key to send, or null when the claim is lost.
   * After a decline that is a new key, saved in this same transaction before
   * any money moves, so a retry that then goes quiet is itself retried under
   * it. After anything else it is the original key: if the first attempt did
   * reach Square, Square returns that payment instead of taking a second one.
   */
  async tryClaimRetry(id: string): Promise<string | null> {
    const database = getDb();
    const docRef = database.collection(COLLECTION).doc(id);
    return database.runTransaction(async (tx) => {
      const charge = docToCharge(await tx.get(docRef));
      if (charge?.status !== 'failed') return null;
      const { idempotencyKey, retries } = retryIdempotencyKey(charge);
      tx.update(docRef, {
        status: 'charging',
        idempotencyKey,
        retries,
        lastError: FieldValue.delete(),
        failure: FieldValue.delete(),
        updatedAt: new Date(),
      });
      return idempotencyKey;
    });
  },

  async markPaid(id: string, squarePaymentId: string): Promise<void> {
    await db.collection(COLLECTION).doc(id).update({
      status: 'paid',
      squarePaymentId,
      resolvedAt: new Date(),
      updatedAt: new Date(),
    });
  },

  /** Failures are loud and terminal — never silently retried. */
  async markFailed(
    id: string,
    lastError: string,
    failure: LessonChargeFailure
  ): Promise<void> {
    await db.collection(COLLECTION).doc(id).update({
      status: 'failed',
      lastError,
      failure,
      resolvedAt: new Date(),
      updatedAt: new Date(),
    });
  },

  /**
   * Forgive a charge that has not been taken: `scheduled → waived`. The reason
   * and the admin who set it are recorded, because a comped block has to stay
   * legible on the record months later.
   */
  async tryWaive(
    id: string,
    waivedReason: string,
    waivedByUid: string
  ): Promise<LessonScheduledCharge | undefined> {
    return tryTerminate(id, 'waived', { waivedReason, waivedByUid });
  },

  /**
   * Stop a charge for teaching that is not going to happen:
   * `scheduled → cancelled`. Separate from `waived` on purpose — "we are not
   * charging for this" and "this is not happening" are different facts.
   */
  /**
   * Drop a lesson from a charge that has not been taken yet, repricing it.
   *
   * A cancelled lesson used to stay inside its planned charge, so a family was
   * billed for teaching that everyone agreed would not happen (#105). Guarded
   * by the same `scheduled` check as the lease: once a charge is in flight or
   * paid, the money has moved and this is a refund conversation, not an edit.
   *
   * Returns false when the charge was not in a state to be edited, so the
   * caller can tell "nothing to do" from "someone else got there first".
   */
  async tryReleaseLesson(
    id: string,
    lessonId: string,
    amountCents: number
  ): Promise<boolean> {
    const database = getDb();
    const docRef = database.collection(COLLECTION).doc(id);
    return database.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const data = snap.data();
      if (!snap.exists || !data || data['status'] !== 'scheduled') return false;
      const lessonIds: string[] = (data['lessonIds'] ?? []) as string[];
      if (!lessonIds.includes(lessonId)) return false;
      tx.update(docRef, {
        lessonIds: lessonIds.filter((x) => x !== lessonId),
        amountCents,
        updatedAt: new Date(),
      });
      return true;
    });
  },

  async tryCancel(id: string): Promise<LessonScheduledCharge | undefined> {
    return tryTerminate(id, 'cancelled');
  },

  /**
   * Make this charge pay for `to` instead of `from` (#209).
   *
   * A reschedule with credit: the family's money now covers the replacement
   * lesson. Unlike `tryReleaseLesson` this applies in **every** status — a paid
   * charge is exactly the case it exists for — because nothing about the money
   * changes: same amount, same idempotency key, same number of lessons. Only
   * the teaching it names moves.
   *
   * Returns false when the charge does not name `from` (already moved, or
   * never did), which makes a retry a no-op.
   */
  async moveCoveredLesson(
    id: string,
    from: string,
    to: string
  ): Promise<boolean> {
    const database = getDb();
    const docRef = database.collection(COLLECTION).doc(id);
    return database.runTransaction(async (tx) => {
      const snap = await tx.get(docRef);
      const data = snap.data();
      if (!snap.exists || !data) return false;
      const next = replaceCoveredLesson(
        (data['lessonIds'] ?? []) as string[],
        from,
        to
      );
      if (!next) return false;
      tx.update(docRef, { lessonIds: next, updatedAt: new Date() });
      return true;
    });
  },
};

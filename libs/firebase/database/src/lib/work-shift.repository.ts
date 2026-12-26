/**
 * Work shifts (`workShifts/{id}`): hours typed in on `/hours`, waiting for an
 * admin to approve them into Square timecards.
 *
 * Every change to an existing shift is a transaction that rereads its status,
 * so a shift cannot be edited once approval has started.
 */
import { getDb, toDate } from './utilities/database.config';
import type { WorkShift, WorkShiftInput, WorkShiftPaySettings } from '@maple/ts/domain';

const COLLECTION = 'workShifts';

function collection() {
  return getDb().collection(COLLECTION);
}

function docToWorkShift(doc: FirebaseFirestore.DocumentSnapshot): WorkShift | undefined {
  if (!doc.exists) return undefined;
  const data = doc.data()!;
  return {
    id: doc.id,
    date: data.date,
    startTime: data.startTime,
    endTime: data.endTime,
    kind: data.kind,
    note: data.note ?? undefined,
    status: data.status,
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
    teamMemberId: data.teamMemberId ?? undefined,
    hourlyRateCents: data.hourlyRateCents ?? undefined,
    approvedAt: data.approvedAt ? toDate(data.approvedAt) : undefined,
    approvedByUid: data.approvedByUid ?? undefined,
    squareTimecardId: data.squareTimecardId ?? undefined,
  };
}

function shiftFields(input: WorkShiftInput) {
  return {
    date: input.date,
    startTime: input.startTime,
    endTime: input.endTime,
    kind: input.kind,
    note: input.note?.trim() || null,
  };
}

/** Why a change was refused; the caller words it for the person. */
export type WorkShiftRefusal = 'not-found' | 'locked' | 'changed' | 'no-rate';

export type WorkShiftChange =
  | { ok: true; shift: WorkShift }
  | { ok: false; reason: WorkShiftRefusal };

export const WorkShiftRepository = {
  /** Every shift on or after `date`, plus any older one not yet approved. */
  async findSince(date: string): Promise<WorkShift[]> {
    const [recent, open] = await Promise.all([
      collection().where('date', '>=', date).get(),
      this.findOpen(),
    ]);
    const byId = new Map(open.map((shift) => [shift.id, shift]));
    for (const doc of recent.docs) {
      const shift = docToWorkShift(doc);
      if (shift) byId.set(shift.id, shift);
    }
    return [...byId.values()];
  },

  /** Shifts still waiting to become timecards. */
  async findOpen(): Promise<WorkShift[]> {
    const snapshot = await collection().where('status', 'in', ['pending', 'approving']).get();
    return snapshot.docs
      .map(docToWorkShift)
      .filter((shift): shift is WorkShift => shift !== undefined);
  },

  async findByDate(date: string): Promise<WorkShift[]> {
    const snapshot = await collection().where('date', '==', date).get();
    return snapshot.docs
      .map(docToWorkShift)
      .filter((shift): shift is WorkShift => shift !== undefined);
  },

  async create(input: WorkShiftInput): Promise<WorkShift> {
    const now = new Date();
    const ref = collection().doc();
    await ref.create({
      ...shiftFields(input),
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    });
    return docToWorkShift(await ref.get())!;
  },

  async update(id: string, input: WorkShiftInput): Promise<WorkShiftChange> {
    const ref = collection().doc(id);
    return getDb().runTransaction(async (tx): Promise<WorkShiftChange> => {
      const shift = docToWorkShift(await tx.get(ref));
      if (!shift) return { ok: false, reason: 'not-found' };
      if (shift.status !== 'pending') return { ok: false, reason: 'locked' };
      const fields = { ...shiftFields(input), updatedAt: new Date() };
      tx.update(ref, fields);
      return { ok: true, shift: { ...shift, ...fields, note: fields.note ?? undefined } };
    });
  },

  async delete(id: string): Promise<WorkShiftRefusal | undefined> {
    const ref = collection().doc(id);
    return getDb().runTransaction(async (tx) => {
      const shift = docToWorkShift(await tx.get(ref));
      if (!shift) return 'not-found';
      if (shift.status !== 'pending') return 'locked';
      tx.delete(ref);
      return undefined;
    });
  },

  /**
   * Lock a shift for approval and fix what it will pay. A shift already
   * `approving` keeps the pay it was first sent with, so a retry is the same
   * request to Square.
   */
  async startApproval(
    id: string,
    seenUpdatedAt: Date,
    pay: WorkShiftPaySettings
  ): Promise<WorkShiftChange> {
    const ref = collection().doc(id);
    return getDb().runTransaction(async (tx): Promise<WorkShiftChange> => {
      const shift = docToWorkShift(await tx.get(ref));
      if (!shift) return { ok: false, reason: 'not-found' };
      if (shift.status === 'approved') return { ok: false, reason: 'locked' };
      if (shift.updatedAt.getTime() !== seenUpdatedAt.getTime()) {
        return { ok: false, reason: 'changed' };
      }
      if (shift.status === 'approving') return { ok: true, shift };
      const hourlyRateCents = pay.rateCents[shift.kind];
      if (hourlyRateCents === undefined) return { ok: false, reason: 'no-rate' };
      const fields = {
        status: 'approving' as const,
        teamMemberId: pay.teamMemberId,
        hourlyRateCents,
      };
      tx.update(ref, fields);
      return { ok: true, shift: { ...shift, ...fields } };
    });
  },

  /** Square has the timecard. */
  async finishApproval(
    id: string,
    squareTimecardId: string,
    approvedByUid?: string
  ): Promise<WorkShift> {
    const ref = collection().doc(id);
    await ref.update({
      status: 'approved',
      squareTimecardId,
      approvedByUid: approvedByUid ?? null,
      approvedAt: new Date(),
    });
    return docToWorkShift(await ref.get())!;
  },

  /** Square refused the timecard, so nothing was made: unlock the shift. */
  async cancelApproval(id: string): Promise<void> {
    await collection()
      .doc(id)
      .update({ status: 'pending', teamMemberId: null, hourlyRateCents: null });
  },
};

/**
 * Registration Activity Repository
 *
 * A registration's history, at `registrations/{id}/activity/{activityId}`.
 * Append-only: there is deliberately no update or delete here.
 */
import { db, toDate } from './utilities/database.config';
import type {
  CreateRegistrationActivityInput,
  RegistrationActivity,
} from '@maple/ts/domain';

function activityCollection(
  registrationId: string
): FirebaseFirestore.CollectionReference {
  return db
    .collection('registrations')
    .doc(registrationId)
    .collection('activity');
}

function docToActivity(
  doc: FirebaseFirestore.DocumentSnapshot
): RegistrationActivity | undefined {
  if (!doc.exists) return undefined;
  const data = doc.data()!;
  return {
    id: doc.id,
    type: data.type,
    at: toDate(data.at),
    actorUid: data.actorUid,
    actorEmail: data.actorEmail,
    byCustomer: data.byCustomer,
    fromStatus: data.fromStatus,
    toStatus: data.toStatus,
    amountCents: data.amountCents,
    squareRefundIds: data.squareRefundIds,
    error: data.error,
    otherRegistrationId: data.otherRegistrationId,
    otherClassId: data.otherClassId,
    otherClassLabel: data.otherClassLabel,
  };
}

export const RegistrationActivityRepository = {
  /** A new, empty entry, for a transaction that writes it with the change itself. */
  newEntryRef(
    registrationId: string
  ): FirebaseFirestore.DocumentReference {
    return activityCollection(registrationId).doc();
  },

  /** Add one entry to a registration's history. */
  async add(
    registrationId: string,
    activity: CreateRegistrationActivityInput
  ): Promise<void> {
    await activityCollection(registrationId).doc().set({ ...activity });
  },

  /**
   * Add an entry without failing the caller. The money or the seat has
   * already changed by then, so an error here must not read as "the refund
   * failed" and invite a second one. A lost entry is logged.
   */
  async record(
    registrationId: string,
    activity: CreateRegistrationActivityInput
  ): Promise<void> {
    try {
      await this.add(registrationId, activity);
    } catch (error) {
      console.error(
        `[registration-activity] could not record ${activity.type} on ${registrationId}`,
        error
      );
    }
  },

  /** A registration's history, newest first. */
  async findByRegistrationId(
    registrationId: string
  ): Promise<RegistrationActivity[]> {
    const snapshot = await activityCollection(registrationId).get();
    return snapshot.docs
      .map((doc) => docToActivity(doc))
      .filter((a): a is RegistrationActivity => a !== undefined)
      .sort((a, b) => b.at.getTime() - a.at.getTime());
  },
};

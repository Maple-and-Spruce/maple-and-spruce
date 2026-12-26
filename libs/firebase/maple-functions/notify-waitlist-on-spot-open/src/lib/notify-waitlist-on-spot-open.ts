/**
 * Notify Waitlist on Spot Open Cloud Function
 *
 * Firestore trigger on registrations. When a registration transitions from
 * an active state (pending/confirmed) to an inactive state
 * (cancelled/refunded/no-show), or is deleted entirely, we treat that as
 * "a spot opened" and broadcast-email everyone who joined the waitlist
 * for that class.
 *
 * Whoever is emailed is stamped `notifiedAt`: signup is one-shot, so the next
 * cancellation does not email them again, and if they miss the spot they can
 * join again. The signup itself is kept, because it still says what kind of
 * class they want (see `waitlist-follow-up.ts` in the domain library).
 *
 * Deployed to us-east4 via CI/CD pipeline.
 */
import {
  onDocumentWritten,
  type Change,
  type DocumentSnapshot,
} from 'firebase-functions/v2/firestore';
import {
  ClassRepository,
  ClassWaitlistRepository,
  getDb,
} from '@maple/firebase/database';
import {
  asPublishable,
  formatPrivateHour,
  getFirstSession,
  isPrivateHourBookable,
  isPrivateHoursClass,
  isRegistrationWindowOpen,
  waitlistEntriesForHour,
} from '@maple/ts/domain';
import type { RegistrationStatus } from '@maple/ts/domain';

/**
 * Public marketing site that hosts the class detail pages. The spot-available
 * email links customers to the live class page so they can re-register — NOT
 * the admin/business app. Mirrors `PUBLIC_SITE_BASE_URL` in
 * `class-catalog-feed.ts`; keep them in sync.
 */
const PUBLIC_SITE_BASE_URL = 'https://mapleandsprucefolkarts.com';

/**
 * Inlined to avoid pulling in the webflow library (and its API SDK) into
 * the maple-core codebase. Mirrors `generateClassSlug` in
 * `@maple/firebase/webflow` — keep them in sync if the slug rules change.
 */
function generateClassSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const ACTIVE_STATUSES: ReadonlySet<RegistrationStatus> = new Set([
  'pending',
  'confirmed',
]);

/**
 * Returns true if this write event represents a registration going from
 * active → inactive (a "spot opened" event).
 *
 * - Delete of an active registration → true
 * - Update from active status to inactive → true
 * - Create of any kind → false (a spot is being taken, not opened)
 * - Update where neither side was active → false
 * - Update where both sides are active (e.g. pending → confirmed) → false
 */
export function isSpotOpeningChange(
  before: DocumentSnapshot | undefined,
  after: DocumentSnapshot | undefined
): boolean {
  const beforeData = before?.exists ? before.data() : undefined;
  const afterData = after?.exists ? after.data() : undefined;

  const wasActive =
    beforeData !== undefined &&
    ACTIVE_STATUSES.has(beforeData['status'] as RegistrationStatus);

  const isActive =
    afterData !== undefined &&
    ACTIVE_STATUSES.has(afterData['status'] as RegistrationStatus);

  return wasActive && !isActive;
}

function formatSessionDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/New_York',
  });
}

export const notifyWaitlistOnSpotOpen = onDocumentWritten(
  {
    document: 'registrations/{registrationId}',
    region: 'us-east4',
  },
  async (event) => {
    const change: Change<DocumentSnapshot> = event.data!;

    if (!isSpotOpeningChange(change.before, change.after)) {
      return;
    }

    const beforeData = change.before?.exists ? change.before.data() : undefined;
    const classId = beforeData?.['classId'] as string | undefined;
    if (!classId) {
      console.log('Spot-open event missing classId, skipping waitlist notify');
      return;
    }

    const [classEntity, waitlistEntries] = await Promise.all([
      ClassRepository.findById(classId),
      ClassWaitlistRepository.findByClassId(classId),
    ]);

    if (waitlistEntries.length === 0) return;
    if (!classEntity) {
      // Class is gone: Firestore keeps a deleted document's subcollections,
      // so remove the waitlist here.
      await ClassWaitlistRepository.clearByClassId(classId);
      return;
    }
    // Cancelled or unpublished: no page to send people to. They stay on the
    // list, so they hear about it if the class comes back.
    if (classEntity.status !== 'published') return;

    const publishable = asPublishable(classEntity);
    if (!publishable) {
      // Published class with no sessions can happen briefly for drafts that
      // were toggled to published before dates were set. Nothing to announce.
      console.warn('Published class has no sessions, not notifying waitlist', {
        classId,
      });
      return;
    }

    // Prefer the real Webflow slug (captured during sync); fall back to the
    // name-derived slug only for classes that haven't synced/backfilled yet.
    const slug = publishable.webflowSlug ?? generateClassSlug(publishable.name);
    const classUrl = `${PUBLIC_SITE_BASE_URL}/classes/${slug}`;

    // A private hour reopened: email the people waiting on that hour and
    // those waiting for any hour, and take only them off the list. An hour
    // that has already started can't be booked, so nobody is emailed.
    let recipients = waitlistEntries;
    let classDate: string;
    let notifiedIds = waitlistEntries.map((e) => e.id);
    if (isPrivateHoursClass(publishable)) {
      const held = beforeData?.['slotStart'];
      const heldDate: Date | undefined = held?.toDate?.() ?? held;
      const slotStart = heldDate ? new Date(heldDate) : undefined;
      if (!slotStart || !isPrivateHourBookable(publishable, slotStart)) {
        return;
      }
      recipients = waitlistEntriesForHour(waitlistEntries, slotStart);
      if (recipients.length === 0) return;
      classDate = formatPrivateHour(slotStart, publishable.durationMinutes);
      // Every entry for this hour or any hour comes off, including a
      // duplicate address that got one email.
      const t = slotStart.getTime();
      notifiedIds = waitlistEntries
        .filter((e) => !e.slotStart || new Date(e.slotStart).getTime() === t)
        .map((e) => e.id);
    } else {
      // The class has started, or its sign-up closed: a spot nobody can take.
      // Common when staff move someone to a make-up after a missed class.
      if (!isRegistrationWindowOpen(publishable)) return;
      classDate = formatSessionDate(getFirstSession(publishable).dateTime);
    }

    const db = getDb();
    const batch = db.batch();

    for (const entry of recipients) {
      const mailRef = db.collection('mail').doc();
      batch.set(mailRef, {
        to: entry.email,
        template: {
          name: 'class-spot-available',
          data: {
            className: publishable.name,
            classDate,
            classUrl,
          },
        },
      });
    }

    await batch.commit();

    console.log('Notified waitlist of spot opening', {
      classId,
      className: publishable.name,
      notified: recipients.length,
    });

    await ClassWaitlistRepository.markNotified(classId, notifiedIds, new Date());
  }
);

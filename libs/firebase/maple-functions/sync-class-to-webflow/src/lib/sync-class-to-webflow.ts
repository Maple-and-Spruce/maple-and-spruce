/**
 * Sync Class to Webflow Cloud Function
 *
 * Firestore trigger that syncs class changes to Webflow CMS.
 * Follows one-way sync pattern: Firebase → Webflow (as per ADR-016).
 *
 * Triggers on:
 * - Class created: Creates new item in Webflow CMS (if status = published)
 * - Class updated: Updates item in Webflow CMS (or creates/removes based on status)
 * - Class deleted: Removes item from Webflow CMS
 *
 * Enriches class data with instructor name and category name before syncing.
 */
import {
  onDocumentWritten,
  type Change,
  type DocumentSnapshot,
} from 'firebase-functions/v2/firestore';
import { defineSecret, defineString } from 'firebase-functions/params';
import type { Class, ClassCategory } from '@maple/ts/domain';
import { asPublishable } from '@maple/ts/domain';
import {
  Webflow,
  WEBFLOW_SECRET_NAMES,
  WEBFLOW_STRING_NAMES,
} from '@maple/firebase/webflow';
import {
  ClassRepository,
  InstructorRepository,
  ClassCategoryRepository,
  RegistrationRepository,
} from '@maple/firebase/database';
import { FirebaseProject } from '@maple/firebase/functions';
import { reportSyncFailure } from '@maple/firebase/sync-alerts';

// Define secrets INLINE to avoid cold start delays
const webflowSecretParams = WEBFLOW_SECRET_NAMES.map((name) =>
  defineSecret(name)
);
const webflowStringParams = WEBFLOW_STRING_NAMES.map((name) =>
  defineString(name)
);

/**
 * Class fields a Webflow CMS card actually renders.
 *
 * Mirrors `SQUARE_RELEVANT_FIELDS` in `syncClassToSquare`. Without this guard
 * the trigger re-runs the whole enrich-and-push on EVERY write to the class
 * document — including `syncClassToSquare`'s own `updateSquareSyncIds`
 * write-back, which lands while this trigger's first invocation is still in
 * flight and has not yet stored `webflowItemId`. Both invocations then look
 * the item up, both miss, and both create one: two CMS items for one class,
 * and whichever loses the write-back is orphaned and never updated again.
 *
 * Any field `mapClassToFieldData` reads must be here, or editing only that
 * field never reaches Webflow. `sync-class-to-webflow.relevant-fields.spec.ts`
 * checks this against the real mapper.
 *
 * `registrationCount` is deliberately absent — it lives on the registrations
 * collection and is `syncRegistrationCount`'s job, not a field on this doc.
 */
const WEBFLOW_RELEVANT_FIELDS: ReadonlyArray<keyof Class> = [
  'name',
  'description',
  'shortDescription',
  'sessions',
  'durationMinutes',
  'registrationClosesAt',
  'capacity',
  'priceCents',
  'imageUrl',
  'thumbnailUrl',
  'galleryImages',
  'instructorId',
  'categoryId',
  'skillLevel',
  'status',
  'location',
  'materialsIncluded',
  'whatToBring',
  'minimumAge',
  'isFeatured',
  // Private hours change the price, spots and date wording on the card.
  'format',
];

/**
 * Whether a write touched anything the CMS card shows. A create or a delete
 * always counts. Compared by value, since `sessions` and `galleryImages` are
 * arrays that are rebuilt on every read.
 */
export function isWebflowRelevantChange(
  before: Class | null,
  after: Class | null
): boolean {
  if (!before || !after) return true;
  return WEBFLOW_RELEVANT_FIELDS.some(
    (field) => JSON.stringify(before[field]) !== JSON.stringify(after[field])
  );
}

/**
 * Resolve the Webflow item ID for a class's category, creating the Webflow
 * item on demand if it doesn't have one yet.
 *
 * The `category` Reference field on a class item is what lets the class
 * template page render related classes with a native Collection List filter,
 * so a missing link is a visibly broken section rather than a cosmetic gap.
 * Two cases produce one: a category created before this sync existed, and a
 * class that syncs before its category's own trigger has landed.
 *
 * Returns `undefined` when the class has no category or the on-demand sync
 * fails — the mapper then leaves any existing reference untouched, and the
 * next class write retries.
 */
async function resolveCategoryWebflowItemId(
  webflow: Webflow,
  category: ClassCategory | null | undefined,
  options: { isDev: boolean; shouldPublish: boolean }
): Promise<string | undefined> {
  if (!category) return undefined;
  if (category.webflowItemId) return category.webflowItemId;

  try {
    console.log('Category has no Webflow item yet, syncing on demand:', {
      categoryId: category.id,
      name: category.name,
    });

    const result = await webflow.classCategoryService.syncClassCategory({
      category,
      publish: options.shouldPublish,
      isDev: options.isDev,
    });

    if (!result.success || !result.webflowItemId) return undefined;

    // Persist so sibling classes skip this path. This write re-fires the
    // category trigger once; that run finds the ID already matching and stops.
    await ClassCategoryRepository.updateWebflowItemId(
      category.id,
      result.webflowItemId
    );

    return result.webflowItemId;
  } catch (error) {
    console.error('On-demand category sync failed:', error);
    return undefined;
  }
}

/**
 * Convert a raw Firestore value to a Date.
 */
function toDateLike(value: unknown): Date | undefined {
  if (!value) return undefined;
  if (value instanceof Date) return value;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: unknown }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? undefined : d;
  }
  return undefined;
}

/**
 * Parse sessions from a Firestore class document, tolerating legacy scalar dateTime.
 */
function parseSessions(
  rawSessions: unknown,
  legacyDateTime: unknown
): { dateTime: Date }[] {
  if (Array.isArray(rawSessions) && rawSessions.length > 0) {
    return rawSessions
      .map((entry) => {
        const dateField =
          entry && typeof entry === 'object' && 'dateTime' in entry
            ? (entry as { dateTime: unknown }).dateTime
            : entry;
        return { dateTime: toDateLike(dateField) ?? new Date() };
      })
      .sort((a, b) => a.dateTime.getTime() - b.dateTime.getTime());
  }

  const legacy = toDateLike(legacyDateTime);
  return legacy ? [{ dateTime: legacy }] : [];
}

/**
 * Extract class data from Firestore snapshot
 */
function extractClass(
  snapshot: DocumentSnapshot | undefined
): Class | null {
  if (!snapshot || !snapshot.exists) {
    return null;
  }

  const data = snapshot.data();
  if (!data) return null;

  return {
    id: snapshot.id,
    ...data,
    sessions: parseSessions(data['sessions'], data['dateTime']),
    registrationClosesAt: toDateLike(data['registrationClosesAt']),
    createdAt: toDateLike(data['createdAt']) ?? new Date(),
    updatedAt: toDateLike(data['updatedAt']) ?? new Date(),
  } as Class;
}

/**
 * After a failed publish sync, check whether the class was deleted or
 * unpublished while the sync ran, and if so make sure it has no Webflow card.
 *
 * The sync is slow (enrichment reads, then several Webflow calls), so a
 * delete or unpublish can land in the middle of it. The E2E teardown does
 * this every run. The sync then fails on its last step, saving the item ID
 * back onto a class that is gone ("No document to update"), or on a Webflow
 * 404. Worse, if the delete trigger looked for the card before this sync
 * created it, the new card is left behind with nothing to remove it.
 *
 * Returns true when the class is no longer published and the cleanup worked,
 * so the failure is expected and needs no alert. Returns false when the
 * class is still published (a real failure). A failed cleanup throws, and
 * the caller alerts on that error instead.
 */
export async function cleanUpAfterRemovedClass(
  webflow: Webflow,
  classId: string,
  shouldPublish: boolean
): Promise<boolean> {
  const current = await ClassRepository.findById(classId);
  if (current?.status === 'published') return false;

  const removed = await webflow.classService.removeClass(
    classId,
    shouldPublish,
    current?.webflowItemId
  );
  console.log(
    'Class was deleted or unpublished mid-sync; skipping alert:',
    { classId, removedStrayItem: removed }
  );
  return true;
}

/**
 * Sync Class to Webflow CMS
 *
 * Firestore trigger that runs when a class document is created, updated, or deleted.
 * Only syncs published classes to Webflow; draft/cancelled/completed classes are removed.
 */
export const syncClassToWebflow = onDocumentWritten(
  {
    document: 'classes/{classId}',
    region: 'us-east4',
    secrets: webflowSecretParams,
  },
  async (event) => {
    const change: Change<DocumentSnapshot> = event.data!;
    const beforeClass = extractClass(change.before);
    const afterClass = extractClass(change.after);

    console.log('Sync class to Webflow triggered:', {
      classId: event.params.classId,
      before: beforeClass
        ? { name: beforeClass.name, status: beforeClass.status }
        : null,
      after: afterClass
        ? { name: afterClass.name, status: afterClass.status }
        : null,
    });

    // Bail before constructing the Webflow client — a write that changes
    // nothing the card renders must not re-enter this sync concurrently with
    // the invocation still handling the real edit. See WEBFLOW_RELEVANT_FIELDS.
    if (!isWebflowRelevantChange(beforeClass, afterClass)) {
      console.log('No Webflow-relevant field changed, skipping sync');
      return;
    }

    const secrets = Object.fromEntries(
      webflowSecretParams.map((s) => [s.name, s.value()])
    ) as Record<(typeof WEBFLOW_SECRET_NAMES)[number], string>;

    const strings = Object.fromEntries(
      webflowStringParams.map((s) => [s.name, s.value()])
    ) as Record<(typeof WEBFLOW_STRING_NAMES)[number], string>;

    const webflow = new Webflow(secrets, strings);

    const isDev = FirebaseProject.isDev;
    const shouldPublish = !isDev;

    try {
      // Case 1: Class deleted
      if (!afterClass) {
        console.log('Class deleted, removing from Webflow');
        const removed = await webflow.classService.removeClass(
          event.params.classId,
          shouldPublish,
          beforeClass?.webflowItemId
        );
        console.log(
          removed
            ? 'Successfully removed from Webflow'
            : 'Class not found in Webflow (already removed?)'
        );
        return;
      }

      // Case 2: Class became unpublished (was published, now draft/cancelled/completed)
      if (
        beforeClass?.status === 'published' &&
        afterClass.status !== 'published'
      ) {
        console.log('Class unpublished, removing from Webflow');
        const removed = await webflow.classService.removeClass(
          afterClass.id,
          shouldPublish,
          afterClass.webflowItemId
        );
        console.log(
          removed
            ? 'Successfully removed from Webflow'
            : 'Class not found in Webflow'
        );
        return;
      }

      // Case 3: Class is not published (skip sync)
      if (afterClass.status !== 'published') {
        console.log('Class is not published, skipping Webflow sync');
        return;
      }

      // Case 4: Class is published — enrich and sync to Webflow.
      // Narrow to PublishableClass before mapping so the Webflow CMS
      // mapper can rely on at least one session existing.
      const publishable = asPublishable(afterClass);
      if (!publishable) {
        console.warn(
          'Published class has no sessions, skipping Webflow sync',
          { classId: afterClass.id, name: afterClass.name }
        );
        return;
      }

      // Fetch enrichment data in parallel
      const [instructor, category, registrationCount] = await Promise.all([
        publishable.instructorId
          ? InstructorRepository.findById(publishable.instructorId)
          : Promise.resolve(null),
        publishable.categoryId
          ? ClassCategoryRepository.findById(publishable.categoryId)
          : Promise.resolve(null),
        RegistrationRepository.countByClassId(publishable.id),
      ]);

      // The `category` Reference field is what makes the related-classes list
      // on the class template page native (legacy #776), so make sure the category
      // exists in Webflow before linking to it. A category that predates the
      // sync — or one whose class syncs before its own trigger lands — has no
      // webflowItemId yet, so create it on demand rather than shipping a class
      // page with an empty related list.
      const categoryWebflowItemId = await resolveCategoryWebflowItemId(
        webflow,
        category,
        { isDev, shouldPublish }
      );

      console.log('Syncing published class to Webflow:', {
        name: publishable.name,
        isDev,
        autoPublish: shouldPublish,
        instructorName: instructor?.name,
        categoryName: category?.name,
        categoryWebflowItemId,
        registrationCount,
      });

      const result = await webflow.classService.syncClass({
        classEntity: publishable,
        publish: shouldPublish,
        isDev,
        instructorName: instructor?.name,
        instructorBio: instructor?.bio,
        instructorImage: instructor?.photoUrl,
        categoryName: category?.name,
        categoryWebflowItemId,
        registrationCount,
        existingWebflowItemId: publishable.webflowItemId,
      });

      console.log('Webflow sync result:', {
        success: result.success,
        webflowItemId: result.webflowItemId,
        webflowSlug: result.webflowSlug,
        isNew: result.isNew,
        isDev,
        published: shouldPublish,
      });

      // Store the Webflow item ID and real slug back in Firestore. Uses a bare
      // update (no updatedAt) and only writes when something actually changed,
      // so the resulting write doesn't re-trigger this sync indefinitely.
      const itemIdChanged =
        !!result.webflowItemId &&
        publishable.webflowItemId !== result.webflowItemId;
      const slugChanged =
        !!result.webflowSlug && publishable.webflowSlug !== result.webflowSlug;
      if (result.success && (itemIdChanged || slugChanged)) {
        await ClassRepository.updateWebflowSync(
          publishable.id,
          result.webflowItemId,
          result.webflowSlug
        );
        console.log('Updated Firestore with Webflow item ID and slug');
      }
    } catch (error) {
      let failure = error;
      // Only a publish sync can race a removal; the delete and unpublish
      // paths are the removal, so their errors always alert.
      if (afterClass?.status === 'published') {
        try {
          if (
            await cleanUpAfterRemovedClass(
              webflow,
              event.params.classId,
              shouldPublish
            )
          ) {
            return;
          }
        } catch (cleanupError) {
          failure = cleanupError;
        }
      }
      console.error('Webflow sync error:', failure);
      await reportSyncFailure({
        source: 'syncClassToWebflow',
        destination: 'Webflow',
        entityType: 'class',
        entityId: event.params.classId,
        entityLabel: (afterClass ?? beforeClass)?.name,
        error: failure,
      });
      // Don't throw — prevent retry loops for Webflow API errors
    }
  }
);

/**
 * Link registrations that were moved to another class with
 * `transfer-registration.ts`, before the portal's "Move to another class"
 * button kept structured links. See `link-moved-registrations-core.ts`.
 *
 * Why it matters: until they are linked, both the original class's instructor
 * and the new class's are owed a share of the one payment.
 *
 * Prints document ids only. Sets `movedToRegistrationId`, `movedToClassId` and
 * `movedAt` on the original, `movedFromRegistrationId` and `movedFromClassId`
 * on the new one. Changes nothing else, and is a no-op once applied.
 *
 * Usage:
 *   npx tsx tools/link-moved-registrations.ts                 # dev, dry run
 *   npx tsx tools/link-moved-registrations.ts --prod          # prod, dry run
 *   npx tsx tools/link-moved-registrations.ts --prod --apply  # prod, write
 *
 * If an original's class is on a pending instructor statement, that statement
 * then reads as out of date: void it and generate it again. If it was already
 * paid, the share comes off that instructor's next statement.
 */
import { initializeApp } from 'firebase-admin/app';
import { Timestamp, getFirestore } from 'firebase-admin/firestore';
import {
  planMoveLinks,
  type StoredRegistration,
} from './link-moved-registrations-core';

const isProd = process.argv.includes('--prod');
const apply = process.argv.includes('--apply');
const projectId = isProd ? 'maple-and-spruce' : 'maple-and-spruce-dev';

async function main(): Promise<void> {
  console.log(`Project: ${projectId}`);
  console.log(
    `Mode:    ${apply ? 'APPLY' : 'DRY RUN (pass --apply to write)'}`
  );

  const db = getFirestore(initializeApp({ projectId }));
  const registrations = db.collection('registrations');
  const snap = await registrations.get();
  const plan = planMoveLinks(
    snap.docs.map((d): StoredRegistration => ({ ...d.data(), id: d.id }))
  );

  console.log(`\nRegistrations scanned: ${snap.size}`);
  console.log(`Already linked:        ${plan.alreadyLinked}`);
  console.log(`To link:               ${plan.links.length}`);
  for (const link of plan.links) {
    console.log(
      `  ${link.fromId} (class ${link.fromClassId}) → ${link.toId} (class ${link.toClassId}), ${link.movedOn}`
    );
  }
  if (plan.problems.length > 0) {
    console.log(`\nCheck by hand: ${plan.problems.length}`);
    for (const { id, reason } of plan.problems) {
      console.log(`  ${id}: ${reason}`);
    }
  }
  if (!apply) return;

  const now = Timestamp.now();
  for (const link of plan.links) {
    const batch = db.batch();
    batch.update(registrations.doc(link.fromId), {
      movedToRegistrationId: link.toId,
      movedToClassId: link.toClassId,
      // The note has only the day; noon in the studio keeps it on that day.
      movedAt: Timestamp.fromDate(new Date(`${link.movedOn}T17:00:00Z`)),
      updatedAt: now,
    });
    batch.update(registrations.doc(link.toId), {
      movedFromRegistrationId: link.fromId,
      movedFromClassId: link.fromClassId,
      updatedAt: now,
    });
    await batch.commit();
    console.log(`Linked ${link.fromId} → ${link.toId}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

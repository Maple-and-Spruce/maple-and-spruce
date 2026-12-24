/**
 * Move staff bookkeeping out of registrations' customer `notes` into
 * `staffNotes`.
 *
 * Transfers, seat changes and invoices were recorded by appending a paragraph
 * to `notes`, which is what the customer typed and what gets emailed to the
 * class instructor. See `registration-staff-notes-core.ts` for which
 * paragraphs count as staff text.
 *
 * Prints registration ids and counts only, never note text: the customer's
 * words do not belong in a terminal log. Registrations whose notes still
 * mention a transfer, seat change or invoice after the split are listed for a
 * person to check in the admin portal.
 *
 * Usage:
 *   npx tsx tools/move-registration-staff-notes.ts                 # dev, dry run
 *   npx tsx tools/move-registration-staff-notes.ts --prod          # prod, dry run
 *   npx tsx tools/move-registration-staff-notes.ts --prod --apply  # prod, write
 *
 * Re-running is a no-op once applied.
 */
import { initializeApp } from 'firebase-admin/app';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import {
  planNotesMove,
  splitNotes,
  type NotesMove,
} from './registration-staff-notes-core';

const isProd = process.argv.includes('--prod');
const apply = process.argv.includes('--apply');
const projectId = isProd ? 'maple-and-spruce' : 'maple-and-spruce-dev';

/** Words that suggest staff text the patterns did not recognise. */
const SUSPICIOUS =
  /Transferred|Square invoice|invoiced|pricePaidCents|registration [A-Za-z0-9]{20}|seats? on \d{4}-/;

function stillLooksLikeStaffText(notes: unknown): boolean {
  if (typeof notes !== 'string') return false;
  const customer = splitNotes(notes).customerNotes;
  return customer !== undefined && SUSPICIOUS.test(customer);
}

function report(scanned: number, moves: NotesMove[], toCheck: string[]): void {
  console.log(`Registrations scanned: ${scanned}`);
  console.log(`To move:               ${moves.length}`);
  for (const m of moves) {
    console.log(
      `  ${m.id}: ${m.movedParagraphs} paragraph(s) → staffNotes; customer note ${m.notes ? 'kept' : 'now empty'}`,
    );
  }
  if (toCheck.length > 0) {
    console.log();
    console.log(
      `Check by hand (customer note may still hold staff text): ${toCheck.length}`,
    );
    for (const id of toCheck) console.log(`  ${id}`);
  }
}

async function main(): Promise<void> {
  console.log(`Project: ${projectId}`);
  console.log(
    `Mode:    ${apply ? 'APPLY' : 'DRY RUN (pass --apply to write)'}`,
  );
  console.log();

  const db = getFirestore(initializeApp({ projectId }));
  const snap = await db.collection('registrations').get();

  const moves: NotesMove[] = [];
  const toCheck: string[] = [];
  for (const doc of snap.docs) {
    const data = doc.data();
    const move = planNotesMove({
      id: doc.id,
      notes: data['notes'],
      staffNotes: data['staffNotes'],
    });
    if (move) moves.push(move);
    if (stillLooksLikeStaffText(move ? move.notes : data['notes'])) {
      toCheck.push(doc.id);
    }
  }

  report(snap.size, moves, toCheck);

  if (!apply || moves.length === 0) return;

  const now = Timestamp.now();
  for (let i = 0; i < moves.length; i += 400) {
    const batch = db.batch();
    for (const m of moves.slice(i, i + 400)) {
      batch.update(db.collection('registrations').doc(m.id), {
        notes: m.notes ?? FieldValue.delete(),
        staffNotes: m.staffNotes,
        updatedAt: now,
      });
    }
    await batch.commit();
  }
  console.log();
  console.log(`✓ Updated ${moves.length} registration(s)`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

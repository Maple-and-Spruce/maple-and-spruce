/**
 * Fill in `squareVariationIds` on products written before the field existed.
 *
 * The Square inventory webhook finds a product by any of its variants'
 * Square variation ids through this list (`ProductRepository
 * .findBySquareVariationId`). Every variant write keeps it current, but a
 * product nothing has written since only has the legacy top-level
 * `squareVariationId`, which names its first variant. Until this runs, a sale
 * of any other variant of such a product is ignored by the webhook (as it
 * always was), and so never reaches Etsy.
 *
 * Writes only `squareVariationIds`, and only where it differs from the
 * variants' ids. It changes no quantity, so the `syncProductInventoryToEtsy`
 * trigger these writes fire does nothing.
 *
 * Credentials: Application Default Credentials
 *   (gcloud auth application-default login)
 *
 * Usage:
 *   npx tsx tools/backfill-product-square-variation-ids.ts --project maple-and-spruce            # dry run
 *   npx tsx tools/backfill-product-square-variation-ids.ts --project maple-and-spruce --execute  # write
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { squareVariationIdsOf } from '@maple/ts/domain';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const projectId = arg('--project');
  const execute = process.argv.includes('--execute');
  if (!projectId) {
    console.error('Usage: --project <id> [--execute]');
    process.exit(2);
  }

  const db = getFirestore(initializeApp({ projectId }));
  const snapshot = await db.collection('products').get();

  const targets: Array<{ id: string; ids: string[] }> = [];
  for (const doc of snapshot.docs) {
    const data = doc.data();
    const variants = Array.isArray(data['variants'])
      ? (data['variants'] as Array<{ squareVariationId?: string }>)
      : [];
    const ids = squareVariationIdsOf(variants);
    if (ids.length === 0 && data['squareVariationId']) {
      ids.push(data['squareVariationId'] as string);
    }
    const stored = (data['squareVariationIds'] as string[] | undefined) ?? [];
    if (ids.length === 0 || JSON.stringify(stored) === JSON.stringify(ids)) {
      continue;
    }
    targets.push({ id: doc.id, ids });
  }

  console.log(
    `${projectId}: ${targets.length} of ${snapshot.size} product(s) need squareVariationIds${execute ? '' : ' (dry run)'}.`
  );

  if (!execute) {
    console.log('Re-run with --execute to write.');
    return;
  }

  // Firestore batches hold 500 writes.
  for (let i = 0; i < targets.length; i += 400) {
    const batch = db.batch();
    for (const t of targets.slice(i, i + 400)) {
      batch.update(db.collection('products').doc(t.id), { squareVariationIds: t.ids });
    }
    await batch.commit();
  }
  console.log(`${projectId}: wrote squareVariationIds on ${targets.length} product(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

/**
 * Mark products that are really Square service items (lessons, repairs) as
 * `kind: 'service'`, so they leave the shop inventory (#388).
 *
 * The catalog sync now skips Square items whose `product_type` is a service,
 * but items it imported before that stay on the inventory page as artistless
 * drafts until they are marked. The table action does it one row at a time;
 * this does a known set at once.
 *
 * The Square item ids come from a read-only catalog search for service
 * product types (APPOINTMENTS_SERVICE, LEGACY_SQUARE_ONLINE_SERVICE). This
 * script never talks to Square: it writes only the Firestore-owned `kind`
 * field, and only on products that are not already marked.
 *
 * Credentials: Application Default Credentials
 *   (gcloud auth application-default login)
 *
 * Usage:
 *   npx tsx tools/mark-service-products.ts --project maple-and-spruce --square-item-ids A,B,C            # dry run
 *   npx tsx tools/mark-service-products.ts --project maple-and-spruce --square-item-ids A,B,C --execute  # write
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const projectId = arg('--project');
  const ids = (arg('--square-item-ids') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const execute = process.argv.includes('--execute');

  if (!projectId || ids.length === 0) {
    console.error('Usage: --project <id> --square-item-ids A,B,C [--execute]');
    process.exit(2);
  }

  const db = getFirestore(initializeApp({ projectId }));
  const products = db.collection('products');

  const targets: Array<{ id: string; squareItemId: string; label: string }> = [];
  for (const squareItemId of ids) {
    const snapshot = await products.where('squareItemId', '==', squareItemId).get();
    if (snapshot.empty) {
      console.log(`  ${squareItemId}: no product (nothing to do)`);
      continue;
    }
    for (const doc of snapshot.docs) {
      const data = doc.data();
      const label = `${doc.id} [${data['status']}] ${data['squareCache']?.['name'] ?? '(no name)'}`;
      if (data['kind'] === 'service') {
        console.log(`  ${squareItemId}: ${label} already a service`);
        continue;
      }
      console.log(`  ${squareItemId}: ${label} -> service`);
      targets.push({ id: doc.id, squareItemId, label });
    }
  }

  if (!execute) {
    console.log(`${projectId}: ${targets.length} product(s) would be marked a service (dry run).`);
    console.log('Re-run with --execute to write.');
    return;
  }

  for (const t of targets) {
    await products.doc(t.id).update({ kind: 'service', updatedAt: new Date() });
  }
  console.log(`${projectId}: marked ${targets.length} product(s) a service.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

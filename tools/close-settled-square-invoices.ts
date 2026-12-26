/**
 * Close Square invoices that are already settled in the portal (#104).
 *
 * Before #104 was fixed, an invoice marked paid by Venmo, cash or check, or
 * voided after that, stayed open in Square: the family could pay it again and
 * kept getting reminders. New ones are closed by `syncInvoiceToSquare`; this is
 * for the ones from before.
 *
 * Prints document ids only, never names. Reads by default; --apply cancels the
 * open ones. SQUARE EMAILS EACH FAMILY that the invoice was cancelled, so read
 * the dry run first. An invoice Square was paid for is only listed: check
 * whether the family paid twice and refund by hand.
 *
 * Credentials:
 *   - Firestore: gcloud auth application-default login
 *   - Square: SQUARE_ACCESS_TOKEN (production with --prod, else sandbox)
 *
 * Usage:
 *   npx tsx tools/close-settled-square-invoices.ts                  # dev, dry run
 *   npx tsx tools/close-settled-square-invoices.ts --prod           # prod, dry run
 *   npx tsx tools/close-settled-square-invoices.ts --prod --apply   # prod, cancel
 */
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { SquareClient, SquareEnvironment } from 'square';
import { InvoicesService } from '@maple/firebase/square';
import {
  closeSettledSquareInvoices,
  type SettledInvoice,
} from './close-settled-square-invoices-core';

const isProd = process.argv.includes('--prod');
const apply = process.argv.includes('--apply');
const projectId = isProd ? 'maple-and-spruce' : 'maple-and-spruce-dev';

async function main(): Promise<void> {
  const token = process.env['SQUARE_ACCESS_TOKEN'];
  if (!token) throw new Error('SQUARE_ACCESS_TOKEN env var is required.');
  console.log(`Project: ${projectId} (${apply ? 'APPLY' : 'dry run'})`);

  const db = getFirestore(initializeApp({ projectId }));
  const snapshot = await db
    .collection('invoices')
    .where('status', 'in', ['paid', 'void'])
    .get();
  const invoices = snapshot.docs.map((doc): SettledInvoice => {
    const data = doc.data();
    return {
      id: doc.id,
      status: data['status'],
      squareInvoiceId: data['squareInvoiceId'],
      paymentRecord: data['paymentRecord'],
    };
  });

  const square = new InvoicesService(
    new SquareClient({
      token,
      environment: isProd
        ? SquareEnvironment.Production
        : SquareEnvironment.Sandbox,
    })
  );
  const results = await closeSettledSquareInvoices(invoices, square, apply);

  for (const r of results) {
    console.log(
      `${r.result.padEnd(16)} ${r.id}  portal=${r.portalStatus} square=${r.squareStatus ?? '?'}${r.error ? `  ${r.error}` : ''}`
    );
  }
  const count = (result: string) =>
    results.filter((r) => r.result === result).length;
  console.log(
    `\n${invoices.length} settled invoices checked: ${count('open')} open, ${count('closed')} closed now, ${count('square-has-money')} where Square also took money, ${count('error')} errors.`
  );
  if (!apply && count('open') > 0) {
    console.log('Nothing changed. Run again with --apply to cancel the open ones.');
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

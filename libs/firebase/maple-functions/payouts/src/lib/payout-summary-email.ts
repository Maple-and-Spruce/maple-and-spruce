/**
 * The summary an instructor is emailed when a statement is marked paid.
 *
 * It runs after the payment is recorded and never throws: a mail problem must
 * not look like the payment failed. The statement is claimed before the mail
 * is queued, so a repeated request cannot email the instructor twice.
 */
import {
  ClassInstructorStatementRepository,
  InstructorRepository,
  getDb,
} from '@maple/firebase/database';
import { queueMail } from '@maple/firebase/functions';
import {
  instructorPayoutEmail,
  type ClassInstructorStatement,
  type PayoutEmailOutcome,
} from '@maple/ts/domain';

export const PAYOUT_EMAIL_TEMPLATE = 'instructor-payout-paid';

export async function emailPayoutSummary(
  statement: ClassInstructorStatement,
  requested: boolean | undefined
): Promise<PayoutEmailOutcome> {
  if (requested !== true) return 'not-requested';
  let claimed = false;
  try {
    const instructor = await InstructorRepository.findById(statement.instructorId);
    const to = instructor?.email?.trim();
    if (!to) return 'no-address';

    // Templates are loaded by hand (tools/seed-email-templates.ts). Mail queued
    // without one fails later, unseen.
    const template = await getDb()
      .collection('email-templates')
      .doc(PAYOUT_EMAIL_TEMPLATE)
      .get();
    if (!template.exists) {
      console.error(`[payouts] email template ${PAYOUT_EMAIL_TEMPLATE} is not loaded`);
      return 'failed';
    }

    claimed = await ClassInstructorStatementRepository.claimSummaryEmail(
      statement.id,
      new Date()
    );
    if (!claimed) return 'already-queued';

    await queueMail({
      to,
      templateName: PAYOUT_EMAIL_TEMPLATE,
      sender: 'maple-spruce',
      data: instructorPayoutEmail(statement),
    });
    return 'queued';
  } catch (error) {
    console.error(`[payouts] summary email for statement ${statement.id} failed`, error);
    if (claimed) await releaseClaim(statement.id);
    return 'failed';
  }
}

async function releaseClaim(id: string): Promise<void> {
  try {
    await ClassInstructorStatementRepository.releaseSummaryEmail(id);
  } catch (error) {
    console.error(`[payouts] could not release the email claim on statement ${id}`, error);
  }
}

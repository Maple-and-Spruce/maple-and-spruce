/**
 * Send Queued Mail (Firestore trigger)
 *
 * Sends every email the business sends by code: anything written to `mail` goes
 * out through Gmail as katie@. Replaces the Trigger Email extension, which
 * Google stops maintaining on 2027-03-31 (#76).
 *
 * - The document keeps its `delivery` field, in the extension's shape. To see
 *   what failed, query `mail` for `delivery.state == 'ERROR'`.
 * - If Gmail cannot be reached or refuses the sign-in, the function throws and
 *   Firebase runs it again, for up to a day. Nothing is sent twice: a mail is
 *   claimed only once sign-in works (see `deliver-mail.ts`).
 * - Never sends from the emulator.
 * - Logs ids and outcomes only, never who a mail was to or what it said.
 */
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { getDb } from '@maple/firebase/database';
import { deliverMail, type MailTransport } from './deliver-mail';

const ACCOUNT = 'katie@mapleandsprucefolkarts.com';

/** A Gmail app password for ACCOUNT. */
const smtpPassword = defineSecret('SMTP_PASSWORD');

let transport: Promise<MailTransport> | undefined;

/** One per instance, loaded on first use to keep the codebase's cold start small. */
function gmail(): Promise<MailTransport> {
  transport ??= import('nodemailer').then(({ createTransport }) =>
    createTransport(
      {
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user: ACCOUNT, pass: smtpPassword.value() },
        // Well inside the function's own limit, so a hung server is an error
        // we record rather than a mail stuck in PROCESSING.
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 30_000,
      },
      { from: `Maple & Spruce Folk Arts Collective <${ACCOUNT}>` }
    )
  );
  return transport;
}

export const sendQueuedMail = onDocumentCreated(
  {
    document: 'mail/{mailId}',
    region: 'us-east4',
    secrets: [smtpPassword],
    timeoutSeconds: 120,
    retry: true,
    // Reminders are queued in bursts and Gmail refuses too many connections at
    // once. With one instance (the global cap), this many send at a time.
    concurrency: 5,
  },
  async (event) => {
    if (!event.data || process.env['FUNCTIONS_EMULATOR'] === 'true') return;

    const mailId = event.params['mailId'];
    const result = await deliverMail(getDb(), event.data.ref, await gmail());
    const log = result === 'failed' ? console.error : console.log;
    log('[sendQueuedMail]', { mailId, result });
  }
);

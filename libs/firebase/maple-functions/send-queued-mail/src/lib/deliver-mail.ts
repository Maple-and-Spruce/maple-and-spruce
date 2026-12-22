import {
  FieldValue,
  Timestamp,
  type DocumentReference,
  type Firestore,
} from 'firebase-admin/firestore';
import { renderMail, type QueuedMail } from './render-mail';

/** How long a sender has to finish before its claim counts as abandoned. */
const LEASE_MS = 60_000;

export interface OutgoingMail {
  from?: string;
  to: string[];
  replyTo?: string;
  subject?: string;
  html?: string;
  text?: string;
}

export interface MailTransport {
  /** Rejects if we cannot reach or sign in to the mail server. */
  verify(): Promise<unknown>;
  sendMail(mail: OutgoingMail): Promise<{
    messageId?: string;
    accepted?: unknown[];
    rejected?: unknown[];
    response?: string;
  }>;
}

/**
 * Sends one `mail` document, at most once.
 *
 * It follows the Trigger Email extension's protocol: claim the document in a
 * transaction (`PENDING` to `PROCESSING`), send, then record `SUCCESS` or
 * `ERROR`. Whoever claims first sends, so this can run beside the extension
 * without a family getting two copies.
 *
 * It checks the mail server BEFORE claiming. If that throws, nothing has been
 * claimed or sent, so the caller can safely try again later (and the extension,
 * while it is still installed, can send it meanwhile).
 */
export async function deliverMail(
  db: Firestore,
  ref: DocumentReference,
  transport: MailTransport
): Promise<'sent' | 'failed' | 'skipped'> {
  if (!isWaiting((await ref.get()).data())) return 'skipped';

  await transport.verify();

  const mail = await claim(db, ref);
  if (!mail) return 'skipped';

  const finished = {
    'delivery.attempts': FieldValue.increment(1),
    'delivery.endTime': FieldValue.serverTimestamp(),
    'delivery.leaseExpireTime': null,
  };
  let info;
  try {
    const to = [mail.to ?? []].flat();
    if (to.length === 0) throw new Error('The mail has no recipient');
    info = await transport.sendMail({
      ...(await renderMail(db, mail)),
      ...(mail.from && { from: mail.from }),
      ...(mail.replyTo && { replyTo: mail.replyTo }),
      to,
    });
  } catch (error) {
    // Not retried: the server may have accepted it before failing, and a
    // second copy of a receipt is worse than a failure someone can see.
    await ref.update({
      ...finished,
      'delivery.state': 'ERROR',
      'delivery.error': String(error),
    });
    return 'failed';
  }

  // Outside the try, so a failed write here never marks a sent mail as failed.
  await ref.update({
    ...finished,
    'delivery.state': 'SUCCESS',
    'delivery.error': null,
    'delivery.info': {
      messageId: info.messageId ?? null,
      accepted: info.accepted ?? [],
      rejected: info.rejected ?? [],
      response: info.response ?? null,
    },
  });
  return 'sent';
}

/** Not yet claimed: new, or the extension has queued it but not started. */
function isWaiting(data: FirebaseFirestore.DocumentData | undefined): boolean {
  if (!data) return false;
  const state = data['delivery']?.state;
  return state === undefined || state === 'PENDING' || state === 'RETRY';
}

function claim(db: Firestore, ref: DocumentReference): Promise<QueuedMail | null> {
  return db.runTransaction(async (transaction) => {
    const data = (await transaction.get(ref)).data();
    if (!isWaiting(data)) return null;

    transaction.update(ref, {
      'delivery.state': 'PROCESSING',
      'delivery.startTime': data?.['delivery']?.startTime ?? Timestamp.now(),
      'delivery.leaseExpireTime': Timestamp.fromMillis(Date.now() + LEASE_MS),
    });
    return data as QueuedMail;
  });
}

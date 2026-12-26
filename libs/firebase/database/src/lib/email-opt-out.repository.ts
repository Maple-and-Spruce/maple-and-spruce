/**
 * Email Opt-Out Repository
 *
 * "Stop these emails" for the occasional emails the portal itself sends about
 * other classes (the waitlist follow-up) or asking for a review (the
 * day-after class email). Newsletter unsubscribes live in
 * MailerLite and are copied here when they turn up on a waitlist. Booking emails (confirmations, reminders) are not affected.
 *
 * - `emailOptOutLinks/{sha256(token)}`: one per email sent, naming the address
 *   its link opts out. Only the hash of the token is stored. Links do not
 *   expire: an opt-out link in an old email has to keep working.
 * - `emailOptOuts/{address}`: who opted out, and where, keyed by normalized
 *   address.
 */
import { createHash, randomBytes } from 'crypto';
import { normalizeEmail } from '@maple/ts/domain';
import { getDb } from './utilities/database.config';

const LINKS = 'emailOptOutLinks';
const OPT_OUTS = 'emailOptOuts';

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** An address can hold a `/`, which a document id cannot. */
function optOutId(email: string): string {
  return encodeURIComponent(normalizeEmail(email));
}

export const EmailOptOutRepository = {
  /** A new opt-out link token for this address. Returned once, stored hashed. */
  async createLinkToken(email: string): Promise<string> {
    const token = randomBytes(24).toString('base64url');
    await getDb()
      .collection(LINKS)
      .doc(hashToken(token))
      .set({ email: normalizeEmail(email), createdAt: new Date() });
    return token;
  },

  /**
   * Opt out the address a link was made for. False when no link matches.
   * Doing it twice is fine.
   */
  async optOutByToken(token: string): Promise<boolean> {
    const link = await getDb().collection(LINKS).doc(hashToken(token)).get();
    const email = link.data()?.['email'] as string | undefined;
    if (!email) return false;
    await EmailOptOutRepository.optOut([email], 'link');
    return true;
  },

  /** Record that these addresses want no more of these emails. */
  async optOut(
    emails: ReadonlyArray<string>,
    source: 'link' | 'mailerlite'
  ): Promise<void> {
    await Promise.all(
      emails.map((email) =>
        getDb()
          .collection(OPT_OUTS)
          .doc(optOutId(email))
          .set({ email: normalizeEmail(email), source, optedOutAt: new Date() })
      )
    );
  },

  /** Which of these addresses have opted out, normalized. */
  async findOptedOut(emails: ReadonlyArray<string>): Promise<Set<string>> {
    const unique = [...new Set(emails.map(normalizeEmail))];
    if (unique.length === 0) return new Set();
    const collection = getDb().collection(OPT_OUTS);
    const docs = await getDb().getAll(
      ...unique.map((email) => collection.doc(optOutId(email)))
    );
    return new Set(unique.filter((_, i) => docs[i].exists));
  },
};

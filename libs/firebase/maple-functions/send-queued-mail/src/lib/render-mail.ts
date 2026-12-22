import type { Firestore } from 'firebase-admin/firestore';

/** What code across the repo writes to the `mail` collection. */
export interface QueuedMail {
  to?: string | string[];
  replyTo?: string;
  from?: string;
  message?: MailContent;
  template?: { name: string; data?: Record<string, unknown> };
}

export interface MailContent {
  subject?: string;
  html?: string;
  text?: string;
}

/**
 * The subject and body to send: the named template filled in with its data, or
 * the message as written. Values are HTML-escaped in the HTML part only.
 */
export async function renderMail(
  db: Firestore,
  mail: QueuedMail
): Promise<MailContent> {
  if (!mail.template) return mail.message ?? {};

  const { name, data = {} } = mail.template;
  const template = await db.collection('email-templates').doc(name).get();
  if (!template.exists) throw new Error(`No email template named "${name}"`);

  // Loaded on first use: every other function in this codebase shares the
  // bundle and should not pay for it on a cold start.
  const { default: Handlebars } = await import('handlebars');
  const fill = (part: keyof MailContent) => {
    const source = template.get(part) as string | undefined;
    if (!source) return mail.message?.[part];
    return Handlebars.compile(source, { noEscape: part !== 'html' })(data);
  };
  return { subject: fill('subject'), html: fill('html'), text: fill('text') };
}

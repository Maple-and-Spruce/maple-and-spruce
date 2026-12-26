/**
 * The customer's email after staff move their registration to another class.
 *
 * Written inline rather than as a stored template, and without a price: what
 * they paid was for the other class, and any difference is settled separately.
 */
import { getSortedSessions, type Class } from '@maple/ts/domain';

const STUDIO_ADDRESS = 'Maple & Spruce, 688 Beulah Rd, Morgantown, WV';
const STUDIO_PHONE = '304-314-4506';

export interface RegistrationMovedEmailInput {
  customerName?: string;
  quantity: number;
  confirmationNumber?: string;
  fromClassName?: string;
  toClass: Pick<
    Class,
    | 'name'
    | 'sessions'
    | 'durationMinutes'
    | 'location'
    | 'materialsIncluded'
    | 'whatToBring'
  >;
}

export interface MailMessage {
  subject: string;
  text: string;
  html: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatSession(at: Date): string {
  return new Date(at).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} minutes`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${hours} hour${hours > 1 ? 's' : ''}${rest ? ` ${rest} min` : ''}`;
}

export function buildRegistrationMovedEmail(
  input: RegistrationMovedEmailInput
): MailMessage {
  const { toClass, quantity } = input;
  const several = quantity > 1;
  const sessions = getSortedSessions(toClass as Class);
  const greeting = `Hi ${input.customerName?.trim() || 'there'},`;
  const moved =
    input.fromClassName && input.fromClassName !== toClass.name
      ? `We moved your registration from ${input.fromClassName} to ${toClass.name}.`
      : `We moved your registration for ${toClass.name} to a new date.`;
  const reserved = several
    ? `Your ${quantity} spots are reserved. Please pass the new date on to the others in your group.`
    : 'Your spot is reserved.';

  const rows: Array<[string, string]> = [
    ['Class', toClass.name],
    ...sessions.map((s): [string, string] => ['When', formatSession(s.dateTime)]),
    [
      'Duration',
      `${formatDuration(toClass.durationMinutes)}${sessions.length > 1 ? ' per session' : ''}`,
    ],
    ['Location', toClass.location || STUDIO_ADDRESS],
    ...(input.confirmationNumber
      ? [['Confirmation', input.confirmationNumber] as [string, string]]
      : []),
  ];
  const extras: Array<[string, string]> = [
    ...(toClass.materialsIncluded
      ? [['Materials included', toClass.materialsIncluded] as [string, string]]
      : []),
    ...(toClass.whatToBring
      ? [['What to bring', toClass.whatToBring] as [string, string]]
      : []),
  ];
  const signOff = 'See you there! The Maple & Spruce team';

  const text = [
    greeting,
    '',
    `${moved} ${reserved}`,
    '',
    ...rows.map(([label, value]) => `${label}: ${value}`),
    ...extras.flatMap(([label, value]) => ['', `${label}: ${value}`]),
    '',
    `Questions? Reply to this email or call us at ${STUDIO_PHONE}.`,
    '',
    signOff,
  ].join('\n');

  const html = `<!DOCTYPE html>
<html lang="en">
<body style="font-family: Georgia, 'Times New Roman', serif; max-width: 600px; margin: 0 auto; padding: 24px; color: #4A3728; line-height: 1.6;">
  <h2 style="color: #4A3728; margin-top: 0;">Your spot${several ? 's are' : ' is'} reserved</h2>
  <p>${escapeHtml(greeting)}</p>
  <p>${escapeHtml(`${moved} ${reserved}`)}</p>
  <table style="border-collapse: collapse; margin: 16px 0;">
${rows
  .map(
    ([label, value]) =>
      `    <tr><td style="padding: 6px 16px 6px 0; color: #7A7A6E; vertical-align: top;">${label}</td><td>${escapeHtml(value)}</td></tr>`
  )
  .join('\n')}
  </table>
${extras
  .map(
    ([label, value]) =>
      `  <p><strong>${label}:</strong> ${escapeHtml(value)}</p>`
  )
  .join('\n')}
  <p>Questions? Reply to this email or call us at <a href="tel:+1${STUDIO_PHONE.replace(/-/g, '')}" style="color: #6B7B5E;">${STUDIO_PHONE}</a>.</p>
  <p style="color: #7A7A6E;">${escapeHtml(signOff)}</p>
</body>
</html>`;

  return {
    subject: `Your spot${several ? 's are' : ' is'} reserved: ${toClass.name}`,
    text,
    html,
  };
}

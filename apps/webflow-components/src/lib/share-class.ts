/**
 * "Invite a friend" on the registration confirmation: what gets shared, and how.
 *
 * The link is the class's own page, whose social preview shows that class's
 * photo, name and short description. It carries utm tags so visits from shared
 * links can be told apart, and nothing about the buyer: no name, email or
 * confirmation number, since the link is passed on to anyone.
 */
const PUBLIC_SITE_BASE_URL = 'https://mapleandsprucefolkarts.com';

export interface ShareableClass {
  classId: string;
  className: string;
  slug: string;
  /** ISO start of the first session. Left out of the message if missing. */
  startsAt?: string;
  /** More than one session: the date is when it starts, not when it is. */
  multipleSessions?: boolean;
  /** Each booking is its own hour, so a friend books one too, not "with me". */
  privateHours?: boolean;
}

export interface ClassShare {
  title: string;
  text: string;
  url: string;
}

export function buildClassShare(cls: ShareableClass): ClassShare {
  const url = `${PUBLIC_SITE_BASE_URL}/classes/${encodeURIComponent(
    cls.slug
  )}?utm_source=share&utm_medium=referral&utm_campaign=registration_share`;

  if (cls.privateHours) {
    return {
      title: cls.className,
      text: `I just booked a time for ${cls.className} at Maple & Spruce. Want to book one too?`,
      url,
    };
  }

  const start = cls.startsAt ? new Date(cls.startsAt) : undefined;
  const date =
    start && !Number.isNaN(start.getTime())
      ? start.toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
          timeZone: 'America/New_York',
        })
      : undefined;
  const when = date
    ? ` ${cls.multipleSessions ? 'starting' : 'on'} ${date}`
    : '';
  return {
    title: cls.className,
    text: `I just signed up for ${cls.className} at Maple & Spruce${when}. Want to join me?`,
    url,
  };
}

export function smsShareUrl({ text, url }: ClassShare): string {
  // `?&body=` is the one form both iPhone and Android accept.
  return `sms:?&body=${encodeURIComponent(`${text} ${url}`)}`;
}

export function emailShareUrl({ title, text, url }: ClassShare): string {
  return `mailto:?subject=${encodeURIComponent(
    title
  )}&body=${encodeURIComponent(`${text}\n\n${url}`)}`;
}

export function facebookShareUrl({ url }: ClassShare): string {
  return `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`;
}

export type ShareMethod = 'native' | 'copy_link' | 'text' | 'email' | 'facebook';

/** GA4's recommended `share` event, through the GTM dataLayer. */
export function trackShareClass(
  win: unknown,
  input: { classId: string; method: ShareMethod }
): void {
  if (win === null || typeof win !== 'object') return;
  const w = win as { dataLayer?: Record<string, unknown>[] };
  const layer = w.dataLayer ?? [];
  layer.push({
    event: 'share',
    method: input.method,
    content_type: 'class',
    item_id: input.classId,
  });
  w.dataLayer = layer;
}

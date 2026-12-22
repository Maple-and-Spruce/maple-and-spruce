/**
 * Waitlist follow-up: one email about other classes of the same category to
 * someone who joined a class waitlist.
 *
 * A waitlist signup says what kind of class someone wants, and until now it
 * was only used if that one class had a cancellation. This finds, for each
 * category, the people worth telling and the open classes to tell them about.
 * Katie reviews the list in the portal and sends it; nothing goes out alone.
 *
 * Who is on it:
 *  - each signup earns ONE follow-up, ever (`followedUpAt`)
 *  - signups older than `WAITLIST_FOLLOW_UP_LOOKBACK_DAYS` are left alone
 *  - anyone who has booked in the category since signing up, or holds a spot
 *    in one of the open classes, already found their class
 *  - anyone who opted out is never listed
 *  - a class someone waitlisted for is never offered back to them; an open
 *    spot there has its own email (`notifyWaitlistOnSpotOpen`)
 *
 * Categories are deliberately narrow (one per kind of class), so "same
 * category" is a close match and there is no scoring here.
 *
 * Pure, and takes `now`, so the page, the inbox and the send agree.
 */
import {
  countOpenPrivateHours,
  formatClassPrice,
  formatSessions,
  isPrivateHoursClass,
  isRegistrationWindowOpen,
  oneSessionPerDay,
} from './class';
import type { Class } from './class';
import type { ClassWaitlistEntry } from './class-waitlist';
import type { Registration } from './registration';

/** A signup older than this no longer counts as interest worth an email. */
export const WAITLIST_FOLLOW_UP_LOOKBACK_DAYS = 365;
/** Most classes named in one email, soonest first. */
export const WAITLIST_FOLLOW_UP_MAX_CLASSES = 3;
/** Where the follow-up is reviewed and sent. */
export const WAITLIST_FOLLOW_UP_PATH = '/classes/waitlist-follow-up';

const PUBLIC_SITE_BASE_URL = 'https://mapleandsprucefolkarts.com';
const DAY_MS = 86_400_000;

type FollowUpClass = Pick<
  Class,
  | 'id'
  | 'name'
  | 'status'
  | 'categoryId'
  | 'format'
  | 'sessions'
  | 'capacity'
  | 'priceCents'
  | 'registrationClosesAt'
  | 'webflowSlug'
  | 'createdAt'
>;

type FollowUpRegistration = Pick<
  Registration,
  'classId' | 'customerEmail' | 'status' | 'quantity' | 'slotStart' | 'createdAt'
>;

/** An open class, in the words the email uses. */
export interface WaitlistOffer {
  classId: string;
  name: string;
  /** "Jan 13, Jan 20 · 6:00 PM". */
  when: string;
  price: string;
  url: string;
}

/** One address, with every signup its email will answer. */
export interface WaitlistFollowUpPerson {
  email: string;
  /** The class they most recently waitlisted for in this category. */
  waitedFor: string;
  /** ISO: when they joined that waitlist. */
  joinedAt: string;
  /** The classes their email will list. */
  offers: WaitlistOffer[];
  signups: Array<{ classId: string; id: string }>;
}

export interface WaitlistFollowUp {
  categoryId: string;
  categoryName: string;
  people: WaitlistFollowUpPerson[];
  /** Every open class in the category, soonest first. */
  openClasses: WaitlistOffer[];
  /**
   * ISO: the newest signup and the newest published class in the category.
   * Both only ever move forward, so a dismissed inbox row stays dismissed
   * until there is someone new or something new to tell them about.
   */
  latestSignupAt: string;
  latestClassAt: string;
}

export interface WaitlistFollowUpSources {
  now: Date;
  signups: ReadonlyArray<ClassWaitlistEntry>;
  classes: ReadonlyArray<FollowUpClass>;
  categories: ReadonlyArray<{ id: string; name: string }>;
  /**
   * Registrations of the open classes (`waitlistFollowUpOpenClasses`), plus
   * any made since the oldest signup. Duplicates are fine.
   */
  registrations: ReadonlyArray<FollowUpRegistration & { id: string }>;
  /** Normalized addresses that asked for no more of these. */
  optedOut: ReadonlySet<string>;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function holdsSpot(r: Pick<Registration, 'status'>): boolean {
  return r.status === 'pending' || r.status === 'confirmed';
}

/** Signups that could still earn a follow-up, before looking at classes. */
export function unansweredSignups(
  signups: ReadonlyArray<ClassWaitlistEntry>,
  now: Date
): ClassWaitlistEntry[] {
  const cutoff = now.getTime() - WAITLIST_FOLLOW_UP_LOOKBACK_DAYS * DAY_MS;
  return signups.filter((s) => !s.followedUpAt && s.createdAt.getTime() >= cutoff);
}

/**
 * Classes that can be offered if they have room: published, taking
 * registrations, and live on the website (no slug means no page to link to).
 */
export function waitlistFollowUpOpenClasses<T extends FollowUpClass>(
  classes: ReadonlyArray<T>,
  now: Date
): T[] {
  return classes.filter(
    (c) =>
      c.status === 'published' &&
      Boolean(c.categoryId) &&
      Boolean(c.webflowSlug) &&
      isRegistrationWindowOpen(c, now)
  );
}

function firstSessionTime(cls: Pick<Class, 'sessions'>): number {
  return Math.min(...cls.sessions.map((s) => new Date(s.dateTime).getTime()));
}

function hasRoom(
  cls: FollowUpClass,
  registrations: ReadonlyArray<FollowUpRegistration>,
  now: Date
): boolean {
  const held = registrations.filter(holdsSpot);
  if (isPrivateHoursClass(cls)) {
    const starts = held.flatMap((r) => (r.slotStart ? [r.slotStart] : []));
    return countOpenPrivateHours(cls, starts, now) > 0;
  }
  return held.reduce((sum, r) => sum + (r.quantity || 1), 0) < cls.capacity;
}

function toOffer(cls: FollowUpClass, now: Date): WaitlistOffer {
  let when: string;
  if (isPrivateHoursClass(cls)) {
    const ahead = cls.sessions.filter(
      (s) => new Date(s.dateTime).getTime() > now.getTime()
    );
    const { dateDisplay } = formatSessions(oneSessionPerDay(ahead));
    // Each day has its own hours, so list the days only.
    when = `Private group hours: ${dateDisplay.replace(/ \d{1,2}:\d{2}\s[AP]M/g, '')}`;
  } else {
    const { dateDisplay, timeDisplay } = formatSessions(cls.sessions);
    when =
      timeDisplay && timeDisplay !== 'Varies'
        ? `${dateDisplay} · ${timeDisplay}`
        : dateDisplay;
  }
  return {
    classId: cls.id,
    name: cls.name,
    when,
    price: isPrivateHoursClass(cls)
      ? `${formatClassPrice(cls.priceCents)} per group`
      : formatClassPrice(cls.priceCents),
    url: `${PUBLIC_SITE_BASE_URL}/classes/${cls.webflowSlug}?utm_source=waitlist&utm_medium=email&utm_campaign=waitlist_follow_up`,
  };
}

/** Every category with someone to tell and something to tell them about. */
export function buildWaitlistFollowUps(
  sources: WaitlistFollowUpSources
): WaitlistFollowUp[] {
  const { now, optedOut } = sources;
  const classById = new Map(sources.classes.map((c) => [c.id, c]));
  const registrations = [
    ...new Map(sources.registrations.map((r) => [r.id, r])).values(),
  ];
  const byClass = new Map<string, FollowUpRegistration[]>();
  for (const r of registrations) {
    byClass.set(r.classId, [...(byClass.get(r.classId) ?? []), r]);
  }

  const open = waitlistFollowUpOpenClasses(sources.classes, now)
    .filter((c) => hasRoom(c, byClass.get(c.id) ?? [], now))
    .sort((a, b) => firstSessionTime(a) - firstSessionTime(b));

  const followUps: WaitlistFollowUp[] = [];
  for (const category of sources.categories) {
    const openHere = open.filter((c) => c.categoryId === category.id);
    if (openHere.length === 0) continue;
    const openIds = new Set(openHere.map((c) => c.id));
    const inCategory = (classId: string) =>
      classById.get(classId)?.categoryId === category.id;

    const allSignups = sources.signups.filter((s) => inCategory(s.classId));
    const byEmail = new Map<string, ClassWaitlistEntry[]>();
    for (const signup of unansweredSignups(allSignups, now)) {
      const key = normalizeEmail(signup.email);
      byEmail.set(key, [...(byEmail.get(key) ?? []), signup]);
    }

    const people: WaitlistFollowUpPerson[] = [];
    for (const [email, signups] of byEmail) {
      if (optedOut.has(email)) continue;
      const earliest = Math.min(...signups.map((s) => s.createdAt.getTime()));
      const alreadyIn = registrations.some(
        (r) =>
          holdsSpot(r) &&
          normalizeEmail(r.customerEmail ?? '') === email &&
          inCategory(r.classId) &&
          (openIds.has(r.classId) || r.createdAt.getTime() >= earliest)
      );
      if (alreadyIn) continue;

      // Every class they ever waitlisted for here, answered or not.
      const waitlisted = new Set(
        allSignups
          .filter((s) => normalizeEmail(s.email) === email)
          .map((s) => s.classId)
      );
      const offers = openHere
        .filter((c) => !waitlisted.has(c.id))
        .slice(0, WAITLIST_FOLLOW_UP_MAX_CLASSES)
        .map((c) => toOffer(c, now));
      if (offers.length === 0) continue;

      const latest = signups.reduce((a, b) => (b.createdAt > a.createdAt ? b : a));
      people.push({
        email: latest.email.trim(),
        waitedFor: classById.get(latest.classId)?.name ?? category.name,
        joinedAt: latest.createdAt.toISOString(),
        offers,
        signups: signups.map((s) => ({ classId: s.classId, id: s.id })),
      });
    }
    if (people.length === 0) continue;

    const newest = (dates: Date[]) =>
      new Date(Math.max(...dates.map((d) => d.getTime()))).toISOString();
    followUps.push({
      categoryId: category.id,
      categoryName: category.name,
      people: people.sort((a, b) => b.joinedAt.localeCompare(a.joinedAt)),
      openClasses: openHere.map((c) => toOffer(c, now)),
      latestSignupAt: newest(allSignups.map((s) => s.createdAt)),
      latestClassAt: newest(
        sources.classes
          .filter((c) => c.categoryId === category.id && c.status === 'published')
          .map((c) => c.createdAt)
      ),
    });
  }
  return followUps;
}

export interface WaitlistFollowUpEmail {
  subject: string;
  heading: string;
  intro: string;
  offers: WaitlistOffer[];
  closing: string;
  reason: string;
}

/**
 * The words of the email. The `waitlist-follow-up` template only lays these
 * out, so the portal's preview shows exactly what is sent. No em dashes.
 */
export function waitlistFollowUpEmail(
  categoryName: string,
  person: Pick<WaitlistFollowUpPerson, 'waitedFor' | 'offers'>
): WaitlistFollowUpEmail {
  const one = person.offers.length === 1;
  return {
    subject: `Open spots: ${categoryName}`,
    heading: one ? 'We have a class you might like' : 'We have classes you might like',
    intro: `You joined the waitlist for ${person.waitedFor}. ${
      one ? 'This upcoming class is similar and has' : 'These upcoming classes are similar and have'
    } open spots:`,
    offers: person.offers,
    closing: 'Spots are first come, first served. We would love to see you in class!',
    reason: 'You are getting this email because you joined a class waitlist with us.',
  };
}

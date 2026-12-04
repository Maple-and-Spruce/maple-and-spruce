/**
 * Class domain types
 *
 * Represents classes/workshops offered by Maple & Spruce.
 * Classes are browsable by category, date, instructor (catalog-first, not calendar-first).
 *
 * Classes support one or more scheduled sessions. Registration logic still
 * treats a class as a single bookable unit — the `sessions` array only
 * affects display across the admin, Webflow CMS, and calendar endpoints.
 *
 * Future payments will use Square (consistent with existing POS integration).
 */
import type { GalleryImage } from './gallery-image';
import type { Room } from './room';

/**
 * Skill level recommendation for a class
 */
export type ClassSkillLevel =
  | 'beginner'
  | 'intermediate'
  | 'advanced'
  | 'all-levels';

/**
 * Class lifecycle status
 */
export type ClassStatus = 'draft' | 'published' | 'cancelled' | 'completed';

/**
 * How people book a class.
 *
 * - `seats`: people register one by one for the class's sessions. Every
 *   class before private hours works this way, so a missing `format` means
 *   `seats`.
 * - `privateHours`: each session is a separate bookable hour. One group books
 *   one session and has the room to itself. `capacity` is the largest group,
 *   and `priceCents` is the price per group, not per person.
 */
export type ClassFormat = 'seats' | 'privateHours';

/** All valid class formats, for validation and pickers. */
export const CLASS_FORMATS: readonly ClassFormat[] = ['seats', 'privateHours'];

/** The format of a class, reading a missing `format` as `seats`. */
export function getClassFormat(classEntity: Pick<Class, 'format'>): ClassFormat {
  return classEntity.format ?? 'seats';
}

/** Whether each session of this class is a separate hour booked by one group. */
export function isPrivateHoursClass(classEntity: Pick<Class, 'format'>): boolean {
  return getClassFormat(classEntity) === 'privateHours';
}

/**
 * A single scheduled session of a class.
 *
 * Each session has its own start `dateTime`. Every session in a class
 * shares the same `durationMinutes` (stored on the parent Class).
 */
export interface ClassSession {
  /** Start date and time of this session */
  dateTime: Date;
}

/**
 * Class/Workshop entity
 */
export interface Class {
  id: string;
  /** Class name/title */
  name: string;
  /** Full description for class detail page */
  description: string;
  /** Short tagline for listings (max 160 chars) */
  shortDescription?: string;
  /** Instructor ID (references Instructor entity) */
  instructorId?: string;
  /**
   * Scheduled sessions for the class. Ordered earliest-first after
   * normalization. May be empty for drafts produced by the Copy admin
   * action; non-empty is enforced by `classValidation` for any class
   * about to be `published`. Use `asPublishable` / `PublishableClass`
   * when downstream code needs the non-empty guarantee at the type level.
   */
  sessions: ClassSession[];
  /**
   * How people book this class. `undefined` = `seats`. For `privateHours`,
   * every session is one bookable hour; see `ClassFormat`.
   */
  format?: ClassFormat;
  /** Duration in minutes (applies to every session) */
  durationMinutes: number;
  /**
   * Optional override for when registration closes.
   * Defaults to the first session's start time if undefined.
   */
  registrationClosesAt?: Date;
  /** Maximum number of participants */
  capacity: number;
  /** Price in cents (e.g., 4500 = $45.00) */
  priceCents: number;
  /** Primary image URL */
  imageUrl?: string;
  /**
   * Card-sized (~800 px) copy of `imageUrl`, for class listings. Uploaded
   * alongside the primary image. Readers fall back to `imageUrl` when absent.
   */
  thumbnailUrl?: string;
  /**
   * Optional supplementary images shown alongside the primary `imageUrl`.
   * Order is encoded by array position. Capped at `GALLERY_IMAGE_MAX`.
   */
  galleryImages?: GalleryImage[];
  /** Class category ID for filtering */
  categoryId?: string;
  /** Skill level recommendation */
  skillLevel: ClassSkillLevel;
  /** Class status */
  status: ClassStatus;
  /** Location (defaults to store address if not specified) */
  location?: string;
  /**
   * Which bookable room sessions occupy, if any. Flows through to the
   * derived CalendarEvents so the class blocks the room's availability.
   */
  room?: Room | null;
  /** Materials included in the price */
  materialsIncluded?: string;
  /** What students should bring */
  whatToBring?: string;
  /** Minimum age requirement (undefined = no minimum) */
  minimumAge?: number;
  /**
   * Fewest confirmed seats the instructor needs for the class to run.
   * Admin-only: never synced to Webflow or exposed on `PublicClass`.
   * `null`/`undefined` = no minimum. About a week before the first session,
   * the daily class job emails staff if confirmed seats are below this.
   * It never cancels or refunds anything; staff act by hand.
   */
  minimumEnrollment?: number | null;
  /**
   * When the "below minimum enrollment" staff alert was sent for this class.
   * Set once by the daily class job so reruns and the admin trigger never
   * resend. Written by the job only, never by create/update callers.
   */
  underMinimumAlertSentAt?: Date;
  /**
   * When the instructor was emailed the customer notes for this class (the
   * day before its first session, #325). Set once by the daily class job.
   * Written by the job only, never by create/update callers.
   */
  instructorNotesSentAt?: Date;
  /**
   * Staff pick for the large photo card on the public /upcoming-classes page.
   * Synced to the Webflow `is-featured` Switch. The page shows the large card
   * only while the class still has seats, so a featured class that fills up
   * drops back to a normal row by itself. `undefined` = not featured.
   */
  isFeatured?: boolean;
  /**
   * Webflow CMS item ID for class listing sync.
   * @see docs/decisions/ADR-016-webflow-integration-strategy.md
   */
  webflowItemId?: string;
  /**
   * The real Webflow CMS slug for this class, captured from the Webflow API
   * response during sync. Webflow auto-suffixes slug collisions (e.g.
   * `stained-glass-tryit-class-b192d`), so the live URL is NOT derivable from
   * `name`. Prefer this over a name-derived slug when building public
   * `/classes/{slug}` links. Undefined until the class has synced (or been
   * backfilled) — callers must fall back to the name-derived slug.
   */
  webflowSlug?: string;
  /**
   * Square catalog ITEM id, set by `syncClassToSquare` after the first
   * successful sync. Presence is the signal that this class is sellable
   * on Square POS in person.
   */
  squareCatalogItemId?: string;
  /**
   * Square catalog ITEM_VARIATION id (one variation per class). Used to
   * adjust inventory and to identify the line item on POS-originated orders.
   */
  squareVariationId?: string;
  /**
   * Square MODIFIER_LIST id for the "Added customer email (required)?" prompt
   * attached to the class item. Forces staff to acknowledge customer
   * collection before tendering at POS.
   */
  squareModifierListId?: string;
  /**
   * Square catalog version for optimistic locking on subsequent updates.
   */
  squareCatalogVersion?: number;
  /**
   * Opt-in to the friend-referral program for this class. When set, every
   * confirmed registration auto-generates a single-use Discount and the
   * confirmation email includes a code the customer can share.
   *
   * Initially configured by editing the class document directly in
   * Firestore; admin form controls will land in a follow-up.
   */
  referralDiscount?: ClassReferralDiscount;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Per-class friend-referral configuration.
 * - `percent`: percentage off the friend's first registration (1–100).
 * - `expiresAfterDays`: how long the generated code stays valid before
 *   the friend must use it (1–365).
 */
export interface ClassReferralDiscount {
  percent: number;
  expiresAfterDays: number;
}

/**
 * Input for creating a new class. External-system IDs (Webflow, Square) are
 * populated by their respective sync functions, never by the create caller.
 */
export type CreateClassInput = Omit<
  Class,
  | 'id'
  | 'createdAt'
  | 'updatedAt'
  | 'webflowItemId'
  | 'squareCatalogItemId'
  | 'squareVariationId'
  | 'squareModifierListId'
  | 'squareCatalogVersion'
  | 'underMinimumAlertSentAt'
  | 'instructorNotesSentAt'
>;

/**
 * Input for updating a class (all fields optional except id)
 */
export type UpdateClassInput = Partial<
  Omit<
    Class,
    'id' | 'createdAt' | 'updatedAt' | 'underMinimumAlertSentAt' | 'instructorNotesSentAt'
  >
> & {
  id: string;
};

/**
 * Session representation for public API consumers (ISO string date).
 */
export interface PublicClassSession {
  dateTime: string;
}

/**
 * Public-facing class information for website display.
 * Includes calculated spotsRemaining and enriched instructor/category names.
 */
export interface PublicClass {
  id: string;
  name: string;
  /**
   * URL slug for the public class detail page, so `/classes/{slug}` resolves
   * correctly. Prefers the real Webflow-assigned slug (`Class.webflowSlug`,
   * which includes any auto-appended collision suffix) and falls back to a
   * name-derived slug for classes that haven't synced yet.
   */
  slug: string;
  shortDescription?: string;
  description: string;
  instructorId?: string;
  /** Enriched from Instructor.name */
  instructorName?: string;
  /** ISO strings for easy client parsing, ordered earliest-first. */
  sessions: PublicClassSession[];
  /** ISO string; omitted if no override (default cutoff = first session). */
  registrationClosesAt?: string;
  /**
   * The server's answer to "can this class be booked right now?"
   * (`isClassRegistrationOpen`), judged by the server's clock when the class
   * was fetched, so a visitor's wrong clock cannot reopen or close it.
   * Optional only for responses from a server older than the field.
   */
  registrationOpen?: boolean;
  durationMinutes: number;
  capacity: number;
  /**
   * Calculated: bookable capacity minus active registrations. For a
   * private-hours class this is the number of open hours.
   */
  spotsRemaining: number;
  /** How people book. Omitted for seat classes. */
  format?: ClassFormat;
  /**
   * Private-hours classes only: ISO starts of the hours already held or
   * booked. Every other session is open.
   */
  bookedSlotStarts?: string[];
  priceCents: number;
  imageUrl?: string;
  /** Card-sized copy of `imageUrl`; see `Class.thumbnailUrl`. */
  thumbnailUrl?: string;
  galleryImages?: GalleryImage[];
  categoryId?: string;
  /** Enriched from ClassCategory.name */
  categoryName?: string;
  skillLevel: ClassSkillLevel;
  location?: string;
  materialsIncluded?: string;
  whatToBring?: string;
  minimumAge?: number;
}

/**
 * Return class sessions sorted earliest-first without mutating the input.
 */
/** Coerce a dateTime value that may be a string (from JSON serialization) to a Date. */
function ensureDate(dt: Date | string): Date {
  return dt instanceof Date ? dt : new Date(dt);
}

export function getSortedSessions(classEntity: Class): ClassSession[] {
  return [...classEntity.sessions].sort(
    (a, b) => ensureDate(a.dateTime).getTime() - ensureDate(b.dateTime).getTime()
  );
}

/** A start time within a day, in local hours and minutes. */
export interface ClockTime {
  hours: number;
  minutes: number;
}

/**
 * Build the sessions of a private-hours class: one session per start time on
 * each date, sorted earliest-first. Start times that repeat are kept once.
 * Times are applied in the runtime's local zone, as the class form does.
 */
export function buildPrivateHourSessions(
  dates: Date[],
  startTimes: ClockTime[]
): ClassSession[] {
  const seen = new Set<number>();
  const sessions: ClassSession[] = [];
  for (const day of dates) {
    for (const t of startTimes) {
      const dt = new Date(day);
      dt.setHours(t.hours, t.minutes, 0, 0);
      if (seen.has(dt.getTime())) continue;
      seen.add(dt.getTime());
      sessions.push({ dateTime: dt });
    }
  }
  return sessions.sort((a, b) => a.dateTime.getTime() - b.dateTime.getTime());
}

/**
 * The distinct start times used by a set of sessions, earliest in the day
 * first. The inverse of `buildPrivateHourSessions` for loading the form.
 */
export function getSessionStartTimes(sessions: ClassSession[]): ClockTime[] {
  const byMinute = new Map<number, ClockTime>();
  for (const s of sessions) {
    const d = ensureDate(s.dateTime);
    byMinute.set(d.getHours() * 60 + d.getMinutes(), {
      hours: d.getHours(),
      minutes: d.getMinutes(),
    });
  }
  return [...byMinute.entries()].sort((a, b) => a[0] - b[0]).map(([, t]) => t);
}

/** One date of a private-hours class and the start times offered on it. */
export interface PrivateHourDate {
  date: Date;
  startTimes: ClockTime[];
}

/**
 * Build the sessions of a private-hours class whose dates each have their own
 * start times, sorted earliest-first. A date with no start times adds nothing.
 */
export function buildPrivateHourSessionsByDate(
  dates: PrivateHourDate[]
): ClassSession[] {
  return dates
    .flatMap(({ date, startTimes }) => buildPrivateHourSessions([date], startTimes))
    .filter(
      (s, i, all) =>
        all.findIndex((o) => o.dateTime.getTime() === s.dateTime.getTime()) === i
    )
    .sort((a, b) => a.dateTime.getTime() - b.dateTime.getTime());
}

/**
 * Split a private-hours class's sessions back into its dates and each date's
 * start times, earliest date first. The inverse of
 * `buildPrivateHourSessionsByDate`, in the runtime's local zone.
 */
export function getPrivateHourDates(sessions: ClassSession[]): PrivateHourDate[] {
  const byDay = new Map<string, ClassSession[]>();
  for (const s of sessions) {
    const d = ensureDate(s.dateTime);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    byDay.set(key, [...(byDay.get(key) ?? []), s]);
  }
  return [...byDay.values()]
    .map((daySessions) => {
      const first = ensureDate(daySessions[0].dateTime);
      const date = new Date(first.getFullYear(), first.getMonth(), first.getDate());
      return { date, startTimes: getSessionStartTimes(daySessions) };
    })
    .sort((a, b) => a.date.getTime() - b.date.getTime());
}

/** Whether every date offers exactly the same start times. */
export function privateHourDatesShareStartTimes(dates: PrivateHourDate[]): boolean {
  const key = (times: ClockTime[]): string =>
    times.map((t) => `${t.hours}:${t.minutes}`).join(',');
  return dates.every((d) => key(d.startTimes) === key(dates[0].startTimes));
}

/**
 * Whether any two sessions overlap, given every session lasts
 * `durationMinutes`. A private hour that overlaps another would let two
 * groups book the same room at once.
 */
export function sessionsOverlap(
  sessions: ClassSession[],
  durationMinutes: number
): boolean {
  const starts = sessions
    .map((s) => ensureDate(s.dateTime).getTime())
    .sort((a, b) => a - b);
  const lengthMs = durationMinutes * 60_000;
  for (let i = 1; i < starts.length; i++) {
    if (starts[i] - starts[i - 1] < lengthMs) return true;
  }
  return false;
}

/**
 * How many units a class sells: seats for a seats class, hours for a
 * private-hours class (one group per hour). Registration counts are compared
 * against this, so "spots remaining" means open hours for private hours.
 */
export function getBookableCapacity(
  classEntity: Pick<Class, 'format' | 'capacity' | 'sessions'>
): number {
  return isPrivateHoursClass(classEntity)
    ? classEntity.sessions.length
    : classEntity.capacity;
}

/** Hours of a private-hours class still ahead of `now` that nobody holds. */
export function countOpenPrivateHours(
  classEntity: Pick<Class, 'sessions'>,
  heldStarts: Array<Date | string>,
  now: Date = new Date()
): number {
  const held = new Set(heldStarts.map((d) => ensureDate(d).getTime()));
  return classEntity.sessions.filter((s) => {
    const t = ensureDate(s.dateTime).getTime();
    return t > now.getTime() && !held.has(t);
  }).length;
}

/**
 * Whether `slotStart` is one of this private-hours class's hours and is still
 * ahead of `now`. The hour's own start is its registration cutoff.
 */
export function isPrivateHourBookable(
  classEntity: Pick<Class, 'format' | 'sessions'>,
  slotStart: Date,
  now: Date = new Date()
): boolean {
  if (!isPrivateHoursClass(classEntity)) return false;
  const t = slotStart.getTime();
  if (Number.isNaN(t) || t <= now.getTime()) return false;
  return classEntity.sessions.some((s) => ensureDate(s.dateTime).getTime() === t);
}

/**
 * A `Class` whose `sessions` is statically known to be non-empty.
 *
 * Use this when downstream code (Webflow CMS mapping, registration cutoff,
 * "first session" displays) genuinely cannot do its job without at least
 * one session. Narrow a `Class` with `asPublishable` at the boundary so
 * the type carries the invariant the rest of the way through.
 */
export type PublishableClass = Class & {
  sessions: [ClassSession, ...ClassSession[]];
};

/**
 * Narrow a `Class` to `PublishableClass` if it has at least one session.
 * Returns `null` for empty-sessions drafts (e.g., produced by the Copy
 * admin action).
 */
export function asPublishable(classEntity: Class): PublishableClass | null {
  return classEntity.sessions.length > 0
    ? (classEntity as PublishableClass)
    : null;
}

/**
 * Return the earliest session of a publishable class. Total — the
 * non-empty guarantee comes from the input type, not a runtime check.
 */
export function getFirstSession(classEntity: PublishableClass): ClassSession {
  return getSortedSessions(classEntity)[0];
}

/**
 * Return the `Date` at which registration closes for a publishable class.
 * Prefers the explicit `registrationClosesAt` override; otherwise falls back
 * to the first session's start time.
 */
export function getRegistrationCutoff(classEntity: PublishableClass): Date {
  return ensureDate(classEntity.registrationClosesAt ?? getFirstSession(classEntity).dateTime);
}

/**
 * Convert a Class to PublicClass with enrichment data.
 *
 * @param classEntity The class to convert
 * @param instructorName Optional instructor name for enrichment
 * @param categoryName Optional category name for enrichment
 * @param registrationCount Number of confirmed registrations (default 0)
 */
/**
 * Build the URL slug for a class name. Mirrors the logic in
 * `@maple/firebase/webflow`'s `generateClassSlug` — kept inline here so the
 * domain layer doesn't reach into the firebase layer. Keep the two in sync.
 */
function buildClassSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function toPublicClass(
  classEntity: Class,
  instructorName?: string,
  categoryName?: string,
  registrationCount = 0,
  /** Private-hours classes: starts of hours held by an active registration. */
  bookedSlotStarts: Array<Date | string> = []
): PublicClass {
  return {
    id: classEntity.id,
    name: classEntity.name,
    slug: classEntity.webflowSlug ?? buildClassSlug(classEntity.name),
    shortDescription: classEntity.shortDescription,
    description: classEntity.description,
    instructorId: classEntity.instructorId,
    instructorName,
    sessions: getSortedSessions(classEntity).map((s) => ({
      dateTime: s.dateTime.toISOString(),
    })),
    registrationClosesAt: classEntity.registrationClosesAt?.toISOString(),
    registrationOpen: isClassRegistrationOpen(classEntity),
    durationMinutes: classEntity.durationMinutes,
    capacity: classEntity.capacity,
    // A private hour is open if it is still ahead and nobody holds it; past
    // hours never count, booked or not.
    spotsRemaining: isPrivateHoursClass(classEntity)
      ? countOpenPrivateHours(classEntity, bookedSlotStarts)
      : Math.max(0, getBookableCapacity(classEntity) - registrationCount),
    ...(isPrivateHoursClass(classEntity)
      ? {
          format: 'privateHours' as const,
          bookedSlotStarts: bookedSlotStarts.map((d) => ensureDate(d).toISOString()),
        }
      : {}),
    priceCents: classEntity.priceCents,
    imageUrl: classEntity.imageUrl,
    thumbnailUrl: classEntity.thumbnailUrl,
    galleryImages: classEntity.galleryImages,
    categoryId: classEntity.categoryId,
    categoryName,
    skillLevel: classEntity.skillLevel,
    location: classEntity.location,
    materialsIncluded: classEntity.materialsIncluded,
    whatToBring: classEntity.whatToBring,
    minimumAge: classEntity.minimumAge,
  };
}

/**
 * Format class price for display (e.g., "$45")
 */
export function formatClassPrice(priceCents: number): string {
  const dollars = priceCents / 100;
  // Classes typically have whole dollar prices
  if (Number.isInteger(dollars)) {
    return `$${dollars}`;
  }
  return `$${dollars.toFixed(2)}`;
}

/**
 * Check if a class is open for registration.
 * A class is open if it's published and the registration cutoff
 * (explicit `registrationClosesAt` or earliest session) is in the future.
 */
export function isClassRegistrationOpen(classEntity: Class): boolean {
  if (classEntity.status !== 'published') return false;
  return isRegistrationWindowOpen(classEntity);
}

/**
 * The fields the registration-window rule reads. A `Class` and a
 * `PublicClass` both carry them, so the public widget applies the same rule
 * the server does.
 */
export interface RegistrationWindow {
  format?: ClassFormat;
  sessions: ReadonlyArray<{ dateTime: Date | string }>;
  registrationClosesAt?: Date | string | null;
}

/**
 * Whether the registration window is still open, ignoring status. The time
 * half of `isClassRegistrationOpen`.
 *
 * - Seat classes close at the cutoff: `registrationClosesAt`, or the first
 *   session's start when there is no override.
 * - A private-hours class stays open while any hour is still ahead; each
 *   hour closes on its own when it starts (`isPrivateHourBookable`).
 * - A class with no sessions is never open.
 */
export function isRegistrationWindowOpen(
  classEntity: RegistrationWindow,
  now: Date = new Date()
): boolean {
  const starts = classEntity.sessions.map((s) => ensureDate(s.dateTime).getTime());
  if (starts.length === 0) return false;
  const nowMs = now.getTime();
  if (isPrivateHoursClass(classEntity)) {
    return starts.some((t) => t > nowMs);
  }
  const cutoff =
    classEntity.registrationClosesAt != null
      ? ensureDate(classEntity.registrationClosesAt).getTime()
      : Math.min(...starts);
  return cutoff > nowMs;
}

/**
 * Check if a class has available spots.
 *
 * @param classEntity The class to check
 * @param registrationCount Current number of registrations
 */
export function hasAvailableSpots(
  classEntity: Class,
  registrationCount: number
): boolean {
  return registrationCount < classEntity.capacity;
}

/**
 * Calculate end time for a specific session.
 */
export function getSessionEndTime(
  session: ClassSession,
  durationMinutes: number
): Date {
  return new Date(ensureDate(session.dateTime).getTime() + durationMinutes * 60 * 1000);
}

/**
 * Format a list of sessions for human display in the configured timezone.
 *
 * Examples (ET):
 * - Single session, any time: `"Apr 15 · 6:00 PM"`
 * - Multi session, shared time: `"Apr 15, Apr 22, Apr 29 · 6:00 PM"`
 * - Multi session, varying times: `"Apr 15 6:00 PM, Apr 22 7:00 PM, Apr 29 6:00 PM"`
 *
 * Returns an object so callers (e.g., the Webflow CMS mapper) can surface
 * the date portion and time portion in separate fields.
 */
export interface FormattedSessions {
  /**
   * Combined human-readable label — dates only if the time is shared,
   * otherwise dates + per-session times interleaved.
   */
  dateDisplay: string;
  /**
   * Shared time string (e.g., `"6:00 PM"`) when every session is at the
   * same time in the target timezone; otherwise `"Varies"`.
   */
  timeDisplay: string;
  /** True when every session shares the same HH:mm in the target timezone. */
  sharedTime: boolean;
}

export function formatSessions(
  sessions: ClassSession[],
  timeZone = 'America/New_York'
): FormattedSessions {
  if (sessions.length === 0) {
    return { dateDisplay: '', timeDisplay: '', sharedTime: true };
  }

  const sorted = [...sessions].sort(
    (a, b) => ensureDate(a.dateTime).getTime() - ensureDate(b.dateTime).getTime()
  );

  const timeOf = (d: Date | string): string =>
    ensureDate(d).toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
    });

  const dateOf = (d: Date | string): string =>
    // Glue month + day with a non-breaking space so e.g. "Jun 13" never wraps
    // mid-token in a comma-separated list of dates.
    ensureDate(d)
      .toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone,
      })
      .replace(' ', ' ');

  const firstTime = timeOf(sorted[0].dateTime);
  const sharedTime = sorted.every((s) => timeOf(s.dateTime) === firstTime);

  if (sharedTime) {
    return {
      dateDisplay: sorted.map((s) => dateOf(s.dateTime)).join(', '),
      timeDisplay: firstTime,
      sharedTime: true,
    };
  }

  return {
    dateDisplay: sorted
      .map((s) => `${dateOf(s.dateTime)} ${timeOf(s.dateTime)}`)
      .join(', '),
    timeDisplay: 'Varies',
    sharedTime: false,
  };
}

/**
 * How a private hour reads on a receipt, email or calendar entry, in the
 * studio's time zone: "Sat, Dec 5, 10:00–11:00 AM".
 */
export function formatPrivateHour(
  slotStart: Date | string,
  durationMinutes: number,
  timeZone = 'America/New_York'
): string {
  const start = ensureDate(slotStart);
  const [day] = groupPrivateHoursByDay(
    [{ dateTime: start }],
    durationMinutes,
    [],
    new Date(start.getTime() - 1),
    timeZone
  );
  return `${day.label}, ${day.hours[0].label}`;
}

/**
 * The Square line-item name for a registration. A private hour names the
 * hour, so the receipt and the Square order say which one was bought.
 */
export function lineItemName(
  classEntity: Pick<Class, 'name' | 'format' | 'durationMinutes'>,
  slotStart?: Date | string
): string {
  if (!slotStart || !isPrivateHoursClass(classEntity)) return classEntity.name;
  return `${classEntity.name}, ${formatPrivateHour(slotStart, classEntity.durationMinutes)}`;
}

/**
 * The first session of each day, in `timeZone`. Lists a private-hours class's
 * dates once each, rather than once per hour.
 */
export function oneSessionPerDay(
  sessions: ClassSession[],
  timeZone = 'America/New_York'
): ClassSession[] {
  const dayKey = new Intl.DateTimeFormat('en-CA', { timeZone });
  const seen = new Set<string>();
  return [...sessions]
    .sort((a, b) => ensureDate(a.dateTime).getTime() - ensureDate(b.dateTime).getTime())
    .filter((s) => {
      const key = dayKey.format(ensureDate(s.dateTime));
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

/** One bookable hour of a private-hours class, ready to show. */
export interface PrivateHourOption {
  /** ISO start; sent back as `slotStart` when booking. */
  start: string;
  /** e.g. "10:00–11:00 AM" in the studio's time zone. */
  label: string;
  /** Held or booked by another group. */
  booked: boolean;
}

/** The bookable hours of one day. */
export interface PrivateHourDay {
  /** YYYY-MM-DD in the studio's time zone. */
  key: string;
  /** e.g. "Sat, Dec 5". */
  label: string;
  hours: PrivateHourOption[];
  /** How many hours on this day are still open. */
  openCount: number;
}

/**
 * Group a private-hours class's future sessions into days for the booking
 * form, marking the hours another group already holds. Past hours are left
 * out. Days and hours are earliest-first, in `timeZone`.
 */
export function groupPrivateHoursByDay(
  sessions: Array<{ dateTime: Date | string }>,
  durationMinutes: number,
  bookedStarts: Array<Date | string>,
  now: Date = new Date(),
  timeZone = 'America/New_York'
): PrivateHourDay[] {
  const booked = new Set(bookedStarts.map((d) => ensureDate(d).getTime()));
  const dayKey = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone,
  });
  const dayLabel = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    timeZone,
  });
  const clock = (d: Date, withPeriod: boolean): string => {
    const full = d.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
    });
    return withPeriod ? full : full.replace(/\s?[AP]M$/, '');
  };
  const period = (d: Date): string =>
    d.toLocaleTimeString('en-US', { hour: 'numeric', timeZone }).slice(-2);

  const days = new Map<string, PrivateHourDay>();
  const starts = sessions
    .map((s) => ensureDate(s.dateTime))
    .filter((d) => d.getTime() > now.getTime())
    .sort((a, b) => a.getTime() - b.getTime());

  for (const start of starts) {
    const end = new Date(start.getTime() + durationMinutes * 60_000);
    // "10:00–11:00 AM", or "11:30 AM–12:30 PM" when the hour crosses noon.
    const samePeriod = period(start) === period(end);
    const label = `${clock(start, !samePeriod)}–${clock(end, true)}`;
    const key = dayKey.format(start);
    const day =
      days.get(key) ??
      ({ key, label: dayLabel.format(start), hours: [], openCount: 0 } as PrivateHourDay);
    const isBooked = booked.has(start.getTime());
    day.hours.push({ start: start.toISOString(), label, booked: isBooked });
    if (!isBooked) day.openCount += 1;
    days.set(key, day);
  }
  return [...days.values()];
}

/** One hour on a private-hours roster, with the group holding it if any. */
export interface PrivateHourRosterHour<R> {
  start: string;
  label: string;
  /** The active (pending or confirmed) registration holding this hour. */
  registration?: R;
}

/** One day of a private-hours roster. */
export interface PrivateHourRosterDay<R> {
  key: string;
  label: string;
  hours: Array<PrivateHourRosterHour<R>>;
  bookedCount: number;
}

/**
 * Every hour of a private-hours class by studio day, past ones included,
 * each with the active registration that holds it. Cancelled and refunded
 * registrations free their hour and are left off.
 */
export function buildPrivateHourRoster<
  R extends { slotStart?: Date | string; status: string },
>(
  classEntity: Pick<Class, 'sessions' | 'durationMinutes'>,
  registrations: ReadonlyArray<R>,
  timeZone = 'America/New_York'
): Array<PrivateHourRosterDay<R>> {
  const byStart = new Map<number, R>();
  for (const r of registrations) {
    if (!r.slotStart || (r.status !== 'pending' && r.status !== 'confirmed')) continue;
    byStart.set(ensureDate(r.slotStart).getTime(), r);
  }
  return groupPrivateHoursByDay(
    classEntity.sessions,
    classEntity.durationMinutes,
    [],
    new Date(0),
    timeZone
  ).map((day) => {
    const hours = day.hours.map((h) => ({
      start: h.start,
      label: h.label,
      registration: byStart.get(new Date(h.start).getTime()),
    }));
    return {
      key: day.key,
      label: day.label,
      hours,
      bookedCount: hours.filter((h) => h.registration).length,
    };
  });
}

/**
 * When a private hour starts, in the studio's time zone, for admin lists that
 * don't have the class at hand: "Sat, Dec 7, 1:00 PM".
 */
export function formatPrivateHourStart(
  slotStart: Date | string,
  timeZone = 'America/New_York'
): string {
  return ensureDate(slotStart).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  });
}

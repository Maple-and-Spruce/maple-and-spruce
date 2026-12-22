/**
 * Read what the waitlist follow-up needs and build it. Shared by the review
 * page, the send, and the Home inbox, so all three agree on who is listed.
 *
 * The rules are `buildWaitlistFollowUps` in the domain library; this only
 * reads, and stops early when nobody is waiting to hear or nothing is open.
 */
import {
  ClassCategoryRepository,
  ClassRepository,
  ClassWaitlistRepository,
  EmailOptOutRepository,
  RegistrationRepository,
} from '@maple/firebase/database';
import {
  buildWaitlistFollowUps,
  unansweredSignups,
  waitlistFollowUpOpenClasses,
  type WaitlistFollowUp,
} from '@maple/ts/domain';

export async function loadWaitlistFollowUps(
  now: Date = new Date()
): Promise<WaitlistFollowUp[]> {
  const [signups, classes] = await Promise.all([
    ClassWaitlistRepository.findAllSignups(),
    // Every class: a signup's own class is usually in the past.
    ClassRepository.findAll(),
  ]);
  const pending = unansweredSignups(signups, now);
  const open = waitlistFollowUpOpenClasses(classes, now);
  if (pending.length === 0 || open.length === 0) return [];

  const oldest = new Date(Math.min(...pending.map((s) => s.createdAt.getTime())));
  const [categories, optedOut, recent, ...forOpenClasses] = await Promise.all([
    ClassCategoryRepository.findAll(),
    EmailOptOutRepository.findOptedOut(pending.map((s) => s.email)),
    RegistrationRepository.findCreatedSince(oldest),
    // An open class may have bookings older than any signup, and they decide
    // whether it has room.
    ...open.map((c) => RegistrationRepository.findByClassId(c.id)),
  ]);

  return buildWaitlistFollowUps({
    now,
    signups,
    classes,
    categories,
    registrations: [...recent, ...forOpenClasses.flat()],
    optedOut,
  });
}

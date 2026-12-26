/**
 * Integration tests for the day-of class reminder system.
 *
 * Drives the admin-callable `triggerClassReminders` (which runs the same
 * business logic as the scheduled `sendClassReminders`) against the
 * Firebase emulator. The scheduled trigger itself isn't reachable via HTTP
 * in the emulator — the admin trigger is the test seam.
 *
 * Coverage matrix (matches the task spec):
 *   1. Class today + paid registration + no reminder yet
 *      → mail doc queued + per-session stamp set on registration.
 *   2. Run twice on same day → only one mail doc per registration.
 *   3. Cancelled / refunded registration → skipped.
 *   4. Class tomorrow → skipped.
 *   5. Class yesterday → skipped.
 *   6. Multiple paid registrations on the same class today → one mail doc each.
 *   7. Multi-session class with a session today (and other sessions on
 *      other days) → reminder fires for today's session only.
 */
import {
  callFunction,
  clearAuthEmulator,
  clearFirestoreEmulator,
  createTestUser,
  getFirestoreDoc,
  listFirestoreDocs,
  setFirestoreDoc,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import {
  ADMIN_USER,
  EMULATOR_CONFIG,
  NON_ADMIN_USER,
} from '@maple/firebase/integration-test-utils';

interface SendClassRemindersResult {
  texts: {
    remindersSent: number;
    reviewsSent: number;
    refused: number;
    failed: number;
  };
  followUps: {
    emailsSent: number;
    skippedRecentlyAsked: number;
    skippedOptedOut: number;
    failed: number;
  };
  mailQueued: number;
  skippedAlreadySent: number;
  skippedNotPaid: number;
  classesWithSessionToday: number;
  underMinimum: {
    classesChecked: number;
    alertsSent: number;
    skippedMinimumMet: number;
    skippedAlreadyAlerted: number;
  };
  instructorNotes: {
    classesChecked: number;
    emailsSent: number;
    skippedNoNotes: number;
    skippedNoEmail: number;
    skippedAlreadySent: number;
  };
}

// ---------------------------------------------------------------------------
// Helpers — build a class scheduled at a specific time today / yesterday /
// tomorrow in ET. The `sendClassReminders` function computes its today
// window in ET, so anchor the times in ET as well.
// ---------------------------------------------------------------------------

const TIMEZONE = 'America/New_York';

/**
 * Returns a Date for "today at 14:00 ET" (or whatever hour the caller
 * passes). Implementation mirrors the logic inside the function under
 * test, but is independent enough that a bug in either side wouldn't be
 * masked by a matching bug here.
 */
function timeAtOffsetDays(offsetDays: number, hourEt = 14, minuteEt = 0): Date {
  const now = new Date();
  // YYYY-MM-DD for "now + offsetDays" in ET.
  const target = new Date(now.getTime() + offsetDays * 24 * 60 * 60 * 1000);
  const ymd = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(target);
  const [yStr, mStr, dStr] = ymd.split('-');
  const y = Number(yStr);
  const m = Number(mStr) - 1;
  const d = Number(dStr);
  const offsetMinutes = getEtOffsetMinutes(target);
  const utcMs =
    Date.UTC(y, m, d, hourEt, minuteEt, 0, 0) - offsetMinutes * 60_000;
  return new Date(utcMs);
}

function getEtOffsetMinutes(at: Date): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = dtf.formatToParts(at);
  const map: Record<string, string> = {};
  for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
  const hour = map['hour'] === '24' ? '00' : map['hour'];
  const tzMs = Date.UTC(
    Number(map['year']),
    Number(map['month']) - 1,
    Number(map['day']),
    Number(hour),
    Number(map['minute']),
    Number(map['second'])
  );
  return Math.round((tzMs - at.getTime()) / 60_000);
}

function buildClass(overrides: {
  name: string;
  sessions: Date[];
  status?: string;
  instructorId?: string;
  location?: string;
  capacity?: number;
  minimumEnrollment?: number;
}): Record<string, unknown> {
  const sessions = overrides.sessions
    .slice()
    .sort((a, b) => a.getTime() - b.getTime());
  return {
    name: overrides.name,
    description: 'Test class for reminder integration tests.',
    sessions: sessions.map((s) => ({ dateTime: s.toISOString() })),
    firstSessionAt: sessions[0].toISOString(),
    durationMinutes: 90,
    capacity: overrides.capacity ?? 12,
    ...(overrides.minimumEnrollment !== undefined
      ? { minimumEnrollment: overrides.minimumEnrollment }
      : {}),
    priceCents: 4500,
    skillLevel: 'beginner',
    status: overrides.status ?? 'published',
    instructorId: overrides.instructorId,
    location: overrides.location,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function buildRegistration(overrides: {
  classId: string;
  email: string;
  name: string;
  status?: string;
  quantity?: number;
  notes?: string;
  reminderSentForSessions?: Record<string, string>;
}): Record<string, unknown> {
  return {
    classId: overrides.classId,
    customerEmail: overrides.email,
    customerName: overrides.name,
    quantity: overrides.quantity ?? 1,
    pricePaidCents: 4770,
    subtotalCents: 4500,
    taxAmountCents: 270,
    taxRatePercent: 6.0,
    status: overrides.status ?? 'confirmed',
    confirmationNumber: 'MS-TEST',
    ...(overrides.notes !== undefined ? { notes: overrides.notes } : {}),
    reminderSentForSessions: overrides.reminderSentForSessions ?? {},
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

async function clearMailCollection(): Promise<void> {
  // The `mail` collection isn't covered by the `clearFirestoreEmulator`
  // call's project default — but clearFirestoreEmulator wipes the entire
  // (default) database, so this is just defense against future divergence.
  const docs = await listFirestoreDocs('mail');
  // No-op if already empty; the per-suite clearFirestoreEmulator call
  // handles wiping. Kept for explicitness inside individual tests.
  if (docs.length > 0) {
    // No bulk delete helper — recreate the firestore from scratch.
    await clearFirestoreEmulator();
  }
}

/**
 * The reminder emails in `mail`, leaving out sync-failure alerts.
 *
 * `mail` is shared. Writing a class doc here fires `syncClassToSquare` and
 * `syncClassToWebflow`, and a trigger still running when the next
 * `beforeEach` wipes Firestore fails to write back to the deleted class.
 * Each failure queues a "sync failed" alert (`reportSyncFailure`) into the
 * freshly cleared `mail` collection. Those alerts are a different
 * function's output, so this suite counts only what the reminder job sent.
 */
async function listReminderMail(): Promise<
  Awaited<ReturnType<typeof listFirestoreDocs>>
> {
  const docs = await listFirestoreDocs('mail');
  return docs.filter((d) => {
    const subject = (d.data as { message?: { subject?: string } }).message
      ?.subject;
    return !subject?.includes(' sync failed: ');
  });
}

async function callTriggerAsAdmin(
  adminToken: string
): Promise<{ status: number; data?: SendClassRemindersResult }> {
  const result = await callFunction<
    Record<string, never>,
    SendClassRemindersResult
  >({
    functionName: 'triggerClassReminders',
    data: {},
    idToken: adminToken,
  });
  return { status: result.status, data: result.data };
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

describe('sendClassReminders (via triggerClassReminders)', () => {
  let adminUser: TestUser;
  let nonAdminUser: TestUser;

  beforeAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();

    adminUser = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    nonAdminUser = await createTestUser(
      NON_ADMIN_USER.email,
      NON_ADMIN_USER.password
    );

    await setFirestoreDoc('admins', adminUser.uid, {
      userId: adminUser.uid,
      email: adminUser.email,
    });
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  beforeEach(async () => {
    // Wipe Firestore but preserve the admin record so the token stays valid.
    await clearFirestoreEmulator();
    await setFirestoreDoc('admins', adminUser.uid, {
      userId: adminUser.uid,
      email: adminUser.email,
    });
  });

  describe('Auth guard', () => {
    it('rejects unauthenticated callers', async () => {
      const result = await callFunction({
        functionName: 'triggerClassReminders',
        data: {},
      });
      expect(result.status).not.toBe(200);
    });

    it('rejects non-admin users', async () => {
      const result = await callFunction({
        functionName: 'triggerClassReminders',
        data: {},
        idToken: nonAdminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });
  });

  describe('Happy path', () => {
    it('queues a reminder and stamps the registration when class is today and registrant is paid', async () => {
      const classId = 'class-today-1';
      const sessionDate = timeAtOffsetDays(0, 14); // 2:00 PM ET today
      const sessionIso = sessionDate.toISOString();

      await setFirestoreDoc(
        'classes',
        classId,
        buildClass({
          name: 'Today Pottery',
          sessions: [sessionDate],
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-1',
        buildRegistration({
          classId,
          email: 'alice@example.com',
          name: 'Alice',
        })
      );

      await clearMailCollection();
      const result = await callTriggerAsAdmin(adminUser.idToken);

      expect(result.status).toBe(200);
      expect(result.data?.mailQueued).toBe(1);
      expect(result.data?.classesWithSessionToday).toBe(1);
      expect(result.data?.skippedAlreadySent).toBe(0);

      const mailDocs = await listReminderMail();
      expect(mailDocs).toHaveLength(1);
      const mail = mailDocs[0].data as {
        to: string;
        template: { name: string; data: Record<string, unknown> };
      };
      expect(mail.to).toBe('alice@example.com');
      expect(mail.template.name).toBe('class-reminder');
      expect(mail.template.data['customerName']).toBe('Alice');
      expect(mail.template.data['className']).toBe('Today Pottery');
      expect(typeof mail.template.data['classDate']).toBe('string');
      expect(typeof mail.template.data['classStartTime']).toBe('string');
      // The review request waits until the day after (class-follow-up).
      expect(mail.template.data).not.toHaveProperty('googleReviewUrl');
      // Default location applies when class.location is unset.
      expect(mail.template.data['classLocation']).toBe(
        '688 Beulah Rd, Morgantown, WV 26508'
      );

      const reg = await getFirestoreDoc('registrations', 'reg-1');
      const stamps = reg?.['reminderSentForSessions'] as
        | Record<string, unknown>
        | undefined;
      expect(stamps).toBeDefined();
      expect(stamps && stamps[sessionIso]).toBeTruthy();
      expect(reg?.['reminderSentAt']).toBeTruthy();
    });

    it('uses the class location when one is set', async () => {
      const classId = 'class-today-loc';
      const sessionDate = timeAtOffsetDays(0, 11);
      await setFirestoreDoc(
        'classes',
        classId,
        buildClass({
          name: 'Studio Class',
          sessions: [sessionDate],
          location: 'The Annex, 200 High St',
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-loc',
        buildRegistration({
          classId,
          email: 'bob@example.com',
          name: 'Bob',
        })
      );

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.status).toBe(200);
      expect(result.data?.mailQueued).toBe(1);

      const mailDocs = await listReminderMail();
      const mail = mailDocs[0].data as {
        template: { data: Record<string, unknown> };
      };
      expect(mail.template.data['classLocation']).toBe(
        'The Annex, 200 High St'
      );
    });

    it('includes instructor name when set', async () => {
      const classId = 'class-today-instr';
      const instructorId = 'instr-1';
      const sessionDate = timeAtOffsetDays(0, 18);

      await setFirestoreDoc('instructors', instructorId, {
        name: 'Jane Weaver',
        email: 'jane@example.com',
        status: 'active',
        bio: 'Weaver',
        specialties: ['weaving'],
        payRateType: 'flat',
        payRate: 5000,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await setFirestoreDoc(
        'classes',
        classId,
        buildClass({
          name: 'Weaving Basics',
          sessions: [sessionDate],
          instructorId,
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-instr',
        buildRegistration({
          classId,
          email: 'cara@example.com',
          name: 'Cara',
        })
      );

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.status).toBe(200);

      const mailDocs = await listReminderMail();
      const mail = mailDocs[0].data as {
        template: { data: Record<string, unknown> };
      };
      expect(mail.template.data['instructorName']).toBe('Jane Weaver');
    });
  });

  describe('Idempotency', () => {
    it('a second run on the same day does not re-send', async () => {
      const classId = 'class-twice';
      const sessionDate = timeAtOffsetDays(0, 10);

      await setFirestoreDoc(
        'classes',
        classId,
        buildClass({
          name: 'Repeat Run Pottery',
          sessions: [sessionDate],
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-twice',
        buildRegistration({
          classId,
          email: 'dee@example.com',
          name: 'Dee',
        })
      );

      const first = await callTriggerAsAdmin(adminUser.idToken);
      expect(first.data?.mailQueued).toBe(1);

      const second = await callTriggerAsAdmin(adminUser.idToken);
      expect(second.data?.mailQueued).toBe(0);
      expect(second.data?.skippedAlreadySent).toBe(1);

      const mailDocs = await listReminderMail();
      expect(mailDocs).toHaveLength(1);
    });
  });

  describe('Status filter', () => {
    it('skips cancelled and refunded registrations', async () => {
      const classId = 'class-status';
      const sessionDate = timeAtOffsetDays(0, 12);
      await setFirestoreDoc(
        'classes',
        classId,
        buildClass({
          name: 'Status Test',
          sessions: [sessionDate],
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-cancelled',
        buildRegistration({
          classId,
          email: 'cancel@example.com',
          name: 'Cancelled',
          status: 'cancelled',
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-refunded',
        buildRegistration({
          classId,
          email: 'refund@example.com',
          name: 'Refunded',
          status: 'refunded',
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-pending',
        buildRegistration({
          classId,
          email: 'pending@example.com',
          name: 'Pending',
          status: 'pending',
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-confirmed',
        buildRegistration({
          classId,
          email: 'confirmed@example.com',
          name: 'Confirmed',
          status: 'confirmed',
        })
      );

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.status).toBe(200);
      // Only the confirmed registrant gets a reminder.
      expect(result.data?.mailQueued).toBe(1);
      expect(result.data?.skippedNotPaid).toBe(3);

      const mailDocs = await listReminderMail();
      expect(mailDocs).toHaveLength(1);
      const mail = mailDocs[0].data as { to: string };
      expect(mail.to).toBe('confirmed@example.com');
    });
  });

  describe('Date filter', () => {
    it('skips classes scheduled tomorrow', async () => {
      const classId = 'class-tomorrow';
      await setFirestoreDoc(
        'classes',
        classId,
        buildClass({
          name: 'Tomorrow Class',
          sessions: [timeAtOffsetDays(1, 14)],
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-tomorrow',
        buildRegistration({
          classId,
          email: 'tom@example.com',
          name: 'Tom',
        })
      );

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.status).toBe(200);
      expect(result.data?.mailQueued).toBe(0);
      expect(result.data?.classesWithSessionToday).toBe(0);
      expect(await listReminderMail()).toHaveLength(0);
    });

    it('skips classes scheduled yesterday', async () => {
      const classId = 'class-yesterday';
      await setFirestoreDoc(
        'classes',
        classId,
        buildClass({
          name: 'Yesterday Class',
          sessions: [timeAtOffsetDays(-1, 14)],
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-yesterday',
        buildRegistration({
          classId,
          email: 'yest@example.com',
          name: 'Yesterday',
        })
      );

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.status).toBe(200);
      expect(result.data?.mailQueued).toBe(0);
      expect(result.data?.classesWithSessionToday).toBe(0);
      expect(await listReminderMail()).toHaveLength(0);
    });
  });

  describe('Day-after email', () => {
    const seedYesterday = async (email: string, extra = {}): Promise<void> => {
      await setFirestoreDoc(
        'classes',
        'class-done',
        buildClass({ name: 'Done Class', sessions: [timeAtOffsetDays(-1, 14)] })
      );
      await setFirestoreDoc('registrations', 'reg-done', {
        ...buildRegistration({ classId: 'class-done', email, name: 'Robin' }),
        ...extra,
      });
    };
    const loadTemplate = () =>
      setFirestoreDoc('email-templates', 'class-follow-up', {
        subject: 's',
        html: 'h',
      });

    it('sends one, once, with a working opt-out link', async () => {
      await loadTemplate();
      await seedYesterday('robin@example.com');
      const first = await callTriggerAsAdmin(adminUser.idToken);
      expect(first.data?.followUps.emailsSent).toBe(1);
      const [mail] = await listReminderMail();
      const { to, template } = mail.data as {
        to: string;
        template: { name: string; data: Record<string, string> };
      };
      expect(to).toBe('robin@example.com');
      expect(template.name).toBe('class-follow-up');
      expect(template.data['newsletterUrl']).toBeTruthy();
      expect(template.data['optOutUrl']).toMatch(/\/email-opt-out#.{20,}/);
      expect(await listFirestoreDocs('emailOptOutLinks')).toHaveLength(1);

      const second = await callTriggerAsAdmin(adminUser.idToken);
      expect(second.data?.followUps.emailsSent).toBe(0);
      expect(second.data?.followUps.skippedRecentlyAsked).toBe(1);
      expect(await listReminderMail()).toHaveLength(1);
    });

    it('stops for someone who uses the link in the email', async () => {
      await loadTemplate();
      await seedYesterday('robin@example.com');
      await callTriggerAsAdmin(adminUser.idToken);
      const [mail] = await listReminderMail();
      const { template } = mail.data as {
        template: { data: Record<string, string> };
      };
      const token = template.data['optOutUrl'].split('#')[1];
      const optOut = await callFunction({
        functionName: 'classWaitlist/optOutOfWaitlistEmails',
        data: { token },
      });
      expect(optOut.status).toBe(200);

      // Another registration, with no sent stamp: only the opt-out stops it.
      await seedYesterday('robin@example.com');
      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.data?.followUps.skippedOptedOut).toBe(1);
      expect(await listReminderMail()).toHaveLength(1);
    });
  });

  describe('Texts', () => {
    const SENT = `${EMULATOR_CONFIG.twilioMockServerUrl}/__sent`;
    const seed = async (sessions: Date[], extra = {}): Promise<void> => {
      await setFirestoreDoc(
        'classes',
        'class-text',
        buildClass({ name: 'Text Class', sessions })
      );
      await setFirestoreDoc('registrations', 'reg-text', {
        ...buildRegistration({
          classId: 'class-text',
          email: 'robin@example.com',
          name: 'Robin',
        }),
        customerPhone: '(304) 555-0123',
        ...extra,
      });
    };
    const listTexts = async (): Promise<Array<{ To: string; Body: string }>> =>
      (await fetch(SENT)).json();

    beforeEach(async () => {
      await fetch(SENT, { method: 'DELETE' });
    });

    it('texts nobody who did not ask', async () => {
      await seed([timeAtOffsetDays(0, 14)]);
      const run = await callTriggerAsAdmin(adminUser.idToken);
      expect(run.data?.mailQueued).toBe(1);
      expect(run.data?.texts.remindersSent).toBe(0);
      expect(await listTexts()).toEqual([]);
    });

    it('sends one reminder on the day, once', async () => {
      await seed([timeAtOffsetDays(0, 14)], { textReminderOptIn: true });
      const first = await callTriggerAsAdmin(adminUser.idToken);
      expect(first.data?.texts.remindersSent).toBe(1);
      const [text] = await listTexts();
      expect(text.To).toBe('+13045550123');
      expect(text.Body).toContain('Text Class is today at 2:00 PM');

      await callTriggerAsAdmin(adminUser.idToken);
      expect(await listTexts()).toHaveLength(1);
    });

    // An afternoon class: due an hour later, so due whenever this suite runs.
    it('sends the thank-you after the last session', async () => {
      await seed([timeAtOffsetDays(-8, 14), timeAtOffsetDays(-1, 14)], {
        textReviewOptIn: true,
      });
      const run = await callTriggerAsAdmin(adminUser.idToken);
      expect(run.data?.texts).toMatchObject({ remindersSent: 0, reviewsSent: 1 });
      expect((await listTexts())[0].Body).toContain('Leave a review: http');
    });

    it('never texts a repeat customer for a second review', async () => {
      // Asked a year ago, under another email but from the same phone.
      await setFirestoreDoc('registrations', 'reg-old', {
        ...buildRegistration({
          classId: 'class-old',
          email: 'robin.old@example.com',
          name: 'Robin',
        }),
        customerPhone: '304-555-0123',
        textReviewSentAt: timeAtOffsetDays(-365),
      });
      await seed([timeAtOffsetDays(-1, 14)], { textReviewOptIn: true });
      const run = await callTriggerAsAdmin(adminUser.idToken);
      expect(run.data?.texts.reviewsSent).toBe(0);
      expect(await listTexts()).toEqual([]);
    });

    it('still sends the email when someone replied STOP', async () => {
      await seed([timeAtOffsetDays(0, 14)], {
        textReminderOptIn: true,
        customerPhone: '(304) 555-0110',
      });
      const run = await callTriggerAsAdmin(adminUser.idToken);
      expect(run.data?.texts.refused).toBe(1);
      expect(run.data?.mailQueued).toBe(1);
    });

    it('tries again on the next run when Twilio was down', async () => {
      await seed([timeAtOffsetDays(0, 14)], {
        textReminderOptIn: true,
        customerPhone: '(304) 555-0150',
      });
      const run = await callTriggerAsAdmin(adminUser.idToken);
      expect(run.data?.texts.failed).toBe(1);
      const stored = await getFirestoreDoc('registrations', 'reg-text');
      expect(stored?.['textReminderSentAt'] ?? null).toBeNull();
    });
  });

  describe('Multiple registrations', () => {
    it('queues one mail doc per paid registration on a class today', async () => {
      const classId = 'class-multi-reg';
      const sessionDate = timeAtOffsetDays(0, 13);
      await setFirestoreDoc(
        'classes',
        classId,
        buildClass({
          name: 'Big Class',
          sessions: [sessionDate],
        })
      );
      await setFirestoreDoc(
        'registrations',
        'multi-1',
        buildRegistration({
          classId,
          email: 'one@example.com',
          name: 'One',
        })
      );
      await setFirestoreDoc(
        'registrations',
        'multi-2',
        buildRegistration({
          classId,
          email: 'two@example.com',
          name: 'Two',
        })
      );
      await setFirestoreDoc(
        'registrations',
        'multi-3',
        buildRegistration({
          classId,
          email: 'three@example.com',
          name: 'Three',
        })
      );

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.status).toBe(200);
      expect(result.data?.mailQueued).toBe(3);

      const mailDocs = await listReminderMail();
      expect(mailDocs).toHaveLength(3);
      const recipients = mailDocs.map((d) => (d.data as { to: string }).to);
      expect(recipients.sort()).toEqual([
        'one@example.com',
        'three@example.com',
        'two@example.com',
      ]);
    });
  });

  describe('Multi-session class', () => {
    it('reminds for today\'s session only and stamps that session key', async () => {
      const classId = 'class-multi-session';
      const sessionToday = timeAtOffsetDays(0, 18);
      const sessionTomorrow = timeAtOffsetDays(1, 18);
      const sessionNextWeek = timeAtOffsetDays(7, 18);

      await setFirestoreDoc(
        'classes',
        classId,
        buildClass({
          name: 'Series Class',
          sessions: [sessionTomorrow, sessionToday, sessionNextWeek],
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-multi-session',
        buildRegistration({
          classId,
          email: 'series@example.com',
          name: 'Series',
        })
      );

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.status).toBe(200);
      expect(result.data?.mailQueued).toBe(1);
      expect(result.data?.classesWithSessionToday).toBe(1);

      const mailDocs = await listReminderMail();
      expect(mailDocs).toHaveLength(1);

      // Only today's ISO key should be stamped — tomorrow and next week
      // remain absent so future runs can fire reminders for them.
      const reg = await getFirestoreDoc('registrations', 'reg-multi-session');
      const stamps = (reg?.['reminderSentForSessions'] ?? {}) as Record<
        string,
        unknown
      >;
      const stampKeys = Object.keys(stamps);
      expect(stampKeys).toHaveLength(1);
      expect(stampKeys[0]).toBe(sessionToday.toISOString());
      expect(stamps[sessionTomorrow.toISOString()]).toBeUndefined();
      expect(stamps[sessionNextWeek.toISOString()]).toBeUndefined();

      // Re-running stays a no-op for the same session.
      const second = await callTriggerAsAdmin(adminUser.idToken);
      expect(second.data?.mailQueued).toBe(0);
      expect(second.data?.skippedAlreadySent).toBe(1);
    });
  });

  describe('Class status filter', () => {
    it('skips draft classes even if a session is today', async () => {
      const classId = 'class-draft-today';
      await setFirestoreDoc(
        'classes',
        classId,
        buildClass({
          name: 'Draft Class',
          sessions: [timeAtOffsetDays(0, 15)],
          status: 'draft',
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-draft',
        buildRegistration({
          classId,
          email: 'draft@example.com',
          name: 'Draft',
        })
      );

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.status).toBe(200);
      expect(result.data?.mailQueued).toBe(0);
      expect(await listReminderMail()).toHaveLength(0);
    });

    it('skips cancelled classes even if a session is today', async () => {
      const classId = 'class-cancelled-today';
      await setFirestoreDoc(
        'classes',
        classId,
        buildClass({
          name: 'Cancelled Class',
          sessions: [timeAtOffsetDays(0, 15)],
          status: 'cancelled',
        })
      );
      await setFirestoreDoc(
        'registrations',
        'reg-canc-class',
        buildRegistration({
          classId,
          email: 'cc@example.com',
          name: 'CC',
        })
      );

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.status).toBe(200);
      expect(result.data?.mailQueued).toBe(0);
      expect(await listReminderMail()).toHaveLength(0);
    });
  });

  describe('Under-minimum staff alert (class a week out)', () => {
    // The emulator loads .env.dev, where ADMIN_ALERT_EMAIL is the +dev alias.
    const STAFF_ALERT_INBOX = 'katie+dev@mapleandsprucefolkarts.com';

    async function staffAlerts(): Promise<
      Array<{ to: string; message: { subject: string; text: string } }>
    > {
      // Match this alert by subject: `mail` also collects other functions'
      // staff alerts (e.g. "sync failed" from the class sync triggers).
      const docs = await listFirestoreDocs('mail');
      return docs
        .map((d) => d.data as { to: string; message?: { subject: string; text: string } })
        .filter((m): m is { to: string; message: { subject: string; text: string } } =>
          Boolean(m.message?.subject.startsWith('Below minimum: '))
        );
    }

    async function seedWeekOutClass(opts: {
      classId: string;
      minimumEnrollment?: number;
      status?: string;
      daysOut?: number;
      confirmedSeats: number[];
      otherStatuses?: string[];
    }): Promise<void> {
      await setFirestoreDoc(
        'classes',
        opts.classId,
        buildClass({
          name: 'Beginner Block Printing',
          sessions: [timeAtOffsetDays(opts.daysOut ?? 7, 14)],
          status: opts.status,
          capacity: 10,
          minimumEnrollment: opts.minimumEnrollment,
        })
      );
      for (const [i, quantity] of opts.confirmedSeats.entries()) {
        await setFirestoreDoc(
          'registrations',
          `${opts.classId}-reg-${i}`,
          buildRegistration({
            classId: opts.classId,
            email: `seat${i}@example.com`,
            name: `Seat ${i}`,
            quantity,
          })
        );
      }
      for (const [i, status] of (opts.otherStatuses ?? []).entries()) {
        await setFirestoreDoc(
          'registrations',
          `${opts.classId}-other-${i}`,
          buildRegistration({
            classId: opts.classId,
            email: `other${i}@example.com`,
            name: `Other ${i}`,
            status,
          })
        );
      }
    }

    it('emails staff once, with the class, count, minimum and portal link', async () => {
      // 2 confirmed docs holding 3 seats; pending and cancelled don't count.
      await seedWeekOutClass({
        classId: 'class-under-min',
        minimumEnrollment: 4,
        confirmedSeats: [1, 2],
        otherStatuses: ['pending', 'cancelled'],
      });

      const first = await callTriggerAsAdmin(adminUser.idToken);
      expect(first.status).toBe(200);
      expect(first.data?.underMinimum).toEqual({
        classesChecked: 1,
        alertsSent: 1,
        skippedMinimumMet: 0,
        skippedAlreadyAlerted: 0,
      });

      const alerts = await staffAlerts();
      expect(alerts).toHaveLength(1);
      expect(alerts[0].to).toBe(STAFF_ALERT_INBOX);
      expect(alerts[0].message.subject).toBe(
        'Below minimum: Beginner Block Printing, 3 of 4 confirmed'
      );
      expect(alerts[0].message.text).toContain(
        'https://business-dev.mapleandsprucefolkarts.com/classes/class-under-min/roster'
      );

      const cls = await getFirestoreDoc('classes', 'class-under-min');
      expect(cls?.['underMinimumAlertSentAt']).toBeTruthy();

      // A rerun (schedule or admin trigger) never resends.
      const second = await callTriggerAsAdmin(adminUser.idToken);
      expect(second.data?.underMinimum.alertsSent).toBe(0);
      expect(second.data?.underMinimum.skippedAlreadyAlerted).toBe(1);
      expect(await staffAlerts()).toHaveLength(1);

      // Nothing was emailed to students: the only non-alert mail would be a
      // templated student email, and there is none.
      const studentMail = (await listReminderMail()).filter(
        (d) => (d.data as { template?: unknown }).template !== undefined
      );
      expect(studentMail).toHaveLength(0);
    });

    it('does not alert when confirmed seats meet the minimum', async () => {
      await seedWeekOutClass({
        classId: 'class-at-min',
        minimumEnrollment: 4,
        confirmedSeats: [2, 2],
      });

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.data?.underMinimum.skippedMinimumMet).toBe(1);
      expect(await staffAlerts()).toHaveLength(0);
      const cls = await getFirestoreDoc('classes', 'class-at-min');
      expect(cls?.['underMinimumAlertSentAt']).toBeFalsy();
    });

    it('ignores classes with no minimum, cancelled classes and other days', async () => {
      await seedWeekOutClass({ classId: 'class-no-min', confirmedSeats: [] });
      await seedWeekOutClass({
        classId: 'class-cancelled-min',
        minimumEnrollment: 4,
        status: 'cancelled',
        confirmedSeats: [],
      });
      await seedWeekOutClass({
        classId: 'class-six-days',
        minimumEnrollment: 4,
        daysOut: 6,
        confirmedSeats: [],
      });
      await seedWeekOutClass({
        classId: 'class-eight-days',
        minimumEnrollment: 4,
        daysOut: 8,
        confirmedSeats: [],
      });

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.status).toBe(200);
      expect(result.data?.underMinimum.classesChecked).toBe(0);
      expect(await staffAlerts()).toHaveLength(0);
    });

    describe('Home inbox row', () => {
      async function underMinimumRow(classId: string) {
        const res = await callFunction<Record<string, never>, {
          items: Array<{ kind: string; href: string; title: string; detail?: string; urgent: boolean }>;
        }>({
          functionName: 'lessons/getInbox',
          data: {},
          idToken: adminUser.idToken,
        });
        expect(res.status).toBe(200);
        return res.data!.items.find(
          (i) => i.kind === 'class-under-minimum' && i.href === `/classes/${classId}/roster`
        );
      }

      it('lists a class short of its minimum, counting confirmed seats only', async () => {
        await seedWeekOutClass({
          classId: 'inbox-under-min',
          minimumEnrollment: 4,
          daysOut: 3,
          confirmedSeats: [1, 1],
          otherStatuses: ['pending', 'cancelled'],
        });

        const row = await underMinimumRow('inbox-under-min');
        expect(row).toBeDefined();
        expect(row?.title).toMatch(/Beginner Block Printing$/);
        expect(row?.detail).toMatch(/^2 of 4 needed · /);
      });

      it('drops the row once the minimum is met', async () => {
        await seedWeekOutClass({
          classId: 'inbox-filled',
          minimumEnrollment: 2,
          daysOut: 3,
          confirmedSeats: [1],
        });
        expect(await underMinimumRow('inbox-filled')).toBeDefined();

        await setFirestoreDoc(
          'registrations',
          'inbox-filled-late',
          buildRegistration({
            classId: 'inbox-filled',
            email: 'late@example.com',
            name: 'Late Seat',
          })
        );
        expect(await underMinimumRow('inbox-filled')).toBeUndefined();
      });

      it('drops the row when the class is cancelled', async () => {
        await seedWeekOutClass({
          classId: 'inbox-cancelled',
          minimumEnrollment: 4,
          daysOut: 3,
          confirmedSeats: [1],
          status: 'cancelled',
        });
        expect(await underMinimumRow('inbox-cancelled')).toBeUndefined();
      });

      it('waits until the class is within a week', async () => {
        await seedWeekOutClass({
          classId: 'inbox-later',
          minimumEnrollment: 4,
          daysOut: 9,
          confirmedSeats: [1],
        });
        expect(await underMinimumRow('inbox-later')).toBeUndefined();
      });
    });
  });
  describe('Customer notes to the instructor (class starts tomorrow, #325)', () => {
    // Invented people throughout.
    const INSTRUCTOR_EMAIL = 'instructor-notes@example.com';

    async function instructorMail(): Promise<
      Array<{ to: string; replyTo?: string; message: { subject: string; text: string } }>
    > {
      const docs = await listFirestoreDocs('mail');
      return docs
        .map(
          (d) =>
            d.data as {
              to: string;
              replyTo?: string;
              message?: { subject: string; text: string };
            }
        )
        .filter(
          (m): m is { to: string; replyTo?: string; message: { subject: string; text: string } } =>
            Boolean(m.message?.subject.startsWith('Notes from your students: '))
        );
    }

    async function seedTomorrowClass(opts: {
      classId: string;
      daysOut?: number;
      instructorEmail?: string | null;
      registrations: Array<{ name: string; status?: string; notes?: string; quantity?: number }>;
    }): Promise<void> {
      const instructorId = `${opts.classId}-instructor`;
      await setFirestoreDoc('instructors', instructorId, {
        name: 'Robin Ashfield',
        ...(opts.instructorEmail === null
          ? {}
          : { email: opts.instructorEmail ?? INSTRUCTOR_EMAIL }),
        status: 'active',
        bio: 'Wreaths',
        specialties: ['wreaths'],
        payRateType: 'flat',
        payRate: 5000,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await setFirestoreDoc(
        'classes',
        opts.classId,
        buildClass({
          name: 'Wreath Making',
          sessions: [timeAtOffsetDays(opts.daysOut ?? 1, 14)],
          instructorId,
        })
      );
      for (const [i, reg] of opts.registrations.entries()) {
        await setFirestoreDoc(
          'registrations',
          `${opts.classId}-reg-${i}`,
          buildRegistration({
            classId: opts.classId,
            email: `student${i}@example.com`,
            name: reg.name,
            status: reg.status,
            notes: reg.notes,
            quantity: reg.quantity,
          })
        );
      }
    }

    it('emails the instructor once, with the notes from seated registrations', async () => {
      await seedTomorrowClass({
        classId: 'class-notes',
        registrations: [
          { name: 'Olive Thompson', notes: 'Peanut allergy', quantity: 2 },
          { name: 'Wren Calloway' },
          { name: 'Fern Abernathy', status: 'cancelled', notes: 'Cancelled, should not show' },
          { name: 'Sage Whitcombe', status: 'pending', notes: 'Left-handed' },
        ],
      });

      const first = await callTriggerAsAdmin(adminUser.idToken);
      expect(first.status).toBe(200);
      expect(first.data?.instructorNotes).toEqual({
        classesChecked: 1,
        emailsSent: 1,
        skippedNoNotes: 0,
        skippedNoEmail: 0,
        skippedAlreadySent: 0,
      });

      const mail = await instructorMail();
      expect(mail).toHaveLength(1);
      expect(mail[0].to).toBe(INSTRUCTOR_EMAIL);
      // Replies reach the studio. The emulator loads .env.dev.
      expect(mail[0].replyTo).toBe('katie+dev@mapleandsprucefolkarts.com');
      expect(mail[0].message.subject).toBe(
        'Notes from your students: Wreath Making, tomorrow'
      );
      expect(mail[0].message.text).toContain('Hi Robin,');
      expect(mail[0].message.text).toContain('- Olive Thompson (2 spots): Peanut allergy');
      expect(mail[0].message.text).toContain('- Sage Whitcombe: Left-handed');
      expect(mail[0].message.text).not.toContain('Cancelled, should not show');
      expect(mail[0].message.text).not.toContain('Wren Calloway');

      const cls = await getFirestoreDoc('classes', 'class-notes');
      expect(cls?.['instructorNotesSentAt']).toBeTruthy();

      // A rerun (schedule or admin trigger) never resends.
      const second = await callTriggerAsAdmin(adminUser.idToken);
      expect(second.data?.instructorNotes.emailsSent).toBe(0);
      expect(second.data?.instructorNotes.skippedAlreadySent).toBe(1);
      expect(await instructorMail()).toHaveLength(1);
    });

    it('sends nothing when nobody left a note', async () => {
      await seedTomorrowClass({
        classId: 'class-quiet',
        registrations: [{ name: 'Wren Calloway' }, { name: 'Olive Thompson', notes: '   ' }],
      });

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.data?.instructorNotes.skippedNoNotes).toBe(1);
      expect(await instructorMail()).toHaveLength(0);
      const cls = await getFirestoreDoc('classes', 'class-quiet');
      expect(cls?.['instructorNotesSentAt']).toBeFalsy();
    });

    it('skips an instructor with no email, and classes on other days', async () => {
      await seedTomorrowClass({
        classId: 'class-no-email',
        instructorEmail: null,
        registrations: [{ name: 'Olive Thompson', notes: 'Peanut allergy' }],
      });
      await seedTomorrowClass({
        classId: 'class-two-days',
        daysOut: 2,
        registrations: [{ name: 'Olive Thompson', notes: 'Peanut allergy' }],
      });

      const result = await callTriggerAsAdmin(adminUser.idToken);
      expect(result.data?.instructorNotes).toMatchObject({
        classesChecked: 1,
        emailsSent: 0,
        skippedNoEmail: 1,
      });
      expect(await instructorMail()).toHaveLength(0);
    });
  });
});

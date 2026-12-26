/**
 * Moving a registration to another class, against real Firestore transactions
 * and triggers: two clicks at once, two people after the last seat, the
 * customer's email, and nothing counted as a second sale.
 */
import {
  ADMIN_USER,
  EMULATOR_CONFIG,
  NON_ADMIN_USER,
  callFunction,
  clearAuthEmulator,
  clearFirestoreEmulator,
  createTestUser,
  getFirestoreDoc,
  listFirestoreDocs,
  setFirestoreDoc,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import type {
  GetRegistrationMoveTargetsRequest,
  GetRegistrationMoveTargetsResponse,
  GetRegistrationResponse,
  MoveRegistrationRequest,
  MoveRegistrationResponse,
} from '@maple/ts/firebase/api-types';

const DAY = 24 * 60 * 60 * 1000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);

const klass = (name: string, days: number, overrides: Record<string, unknown> = {}) => ({
  name,
  description: 'A class.',
  sessions: [{ dateTime: inDays(days) }],
  // The class list is sorted by it, so a class without it is never listed.
  firstSessionAt: inDays(days),
  durationMinutes: 120,
  capacity: 8,
  priceCents: 9000,
  skillLevel: 'all-levels',
  status: 'published',
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

const registration = (classId: string, overrides: Record<string, unknown> = {}) => ({
  classId,
  customerEmail: 'robin@example.com',
  customerName: 'Robin Ashfield',
  quantity: 1,
  pricePaidCents: 7950,
  subtotalCents: 7500,
  taxAmountCents: 450,
  taxRatePercent: 6,
  squarePaymentId: 'pay-move-1',
  confirmationNumber: 'MS-MOVE22',
  source: 'web',
  status: 'confirmed',
  notes: 'Left-handed',
  fbc: 'fb.1.1.click',
  reminderSentAt: inDays(-3),
  reminderSentForSessions: { old: inDays(-3) },
  createdAt: inDays(-30),
  updatedAt: inDays(-30),
  ...overrides,
});

function message(result: { error?: unknown }): string {
  return (result.error as { message?: string } | undefined)?.message ?? '';
}

describe('moveRegistration', () => {
  let admin: TestUser;
  let nonAdmin: TestUser;

  const move = (data: Partial<MoveRegistrationRequest>, user: TestUser | null = admin) =>
    callFunction<Partial<MoveRegistrationRequest>, MoveRegistrationResponse>({
      functionName: 'registrations/moveRegistration',
      data: { id: 'reg-1', targetClassId: 'new', emailCustomer: true, ...data },
      idToken: user?.idToken,
    });
  const holding = async (classId: string) =>
    (await listFirestoreDocs('registrations')).filter(
      (r) => r.data['classId'] === classId && r.data['status'] === 'confirmed'
    );
  const moveMails = async () =>
    (await listFirestoreDocs('mail')).filter((m) => m.id.startsWith('registration-moved-'));

  beforeAll(async () => {
    await clearAuthEmulator();
    admin = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
    nonAdmin = await createTestUser(NON_ADMIN_USER.email, NON_ADMIN_USER.password);
  });

  beforeEach(async () => {
    await clearFirestoreEmulator();
    await setFirestoreDoc('admins', admin.uid, { userId: admin.uid, email: admin.email });
    // The class they missed is over: a make-up.
    await setFirestoreDoc('classes', 'old', klass('Wheel Pottery', -3));
    await setFirestoreDoc('classes', 'new', klass('Hand-Built Clay', 14));
    await setFirestoreDoc('registrations', 'reg-1', registration('old'));
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  it('waits while a customer is cancelling it online, then goes through', async () => {
    const hold = (heldUntil: Date) =>
      setFirestoreDoc('registrations/reg-1/locks', 'cancellation', { heldUntil });
    await hold(new Date(Date.now() + 60_000));
    const refused = await move({});
    expect(refused.status).toBe(400);
    expect(message(refused)).toContain('cancelling this registration right now');
    expect(await holding('new')).toHaveLength(0);

    await hold(new Date(Date.now() - 1000));
    expect((await move({})).status).toBe(200);
    expect(await holding('new')).toHaveLength(1);
  });

  it('is for admins and clerks', async () => {
    expect((await move({}, null)).status).toBe(401);
    expect((await move({}, nonAdmin)).status).toBe(403);
    const targets = await callFunction({
      functionName: 'registrations/getRegistrationMoveTargets',
      data: { id: 'reg-1' },
      idToken: nonAdmin.idToken,
    });
    expect(targets.status).toBe(403);
  });

  it('offers only upcoming classes with room', async () => {
    await setFirestoreDoc('classes', 'full', klass('Stained Glass', 7, { capacity: 1 }));
    await setFirestoreDoc('registrations', 'other', registration('full', { squarePaymentId: 'pay-x' }));
    await setFirestoreDoc('classes', 'draft', klass('Mosaics', 7, { status: 'draft' }));
    const result = await callFunction<
      GetRegistrationMoveTargetsRequest,
      GetRegistrationMoveTargetsResponse
    >({
      functionName: 'registrations/getRegistrationMoveTargets',
      data: { id: 'reg-1' },
      idToken: admin.idToken,
    });
    expect(result.status).toBe(200);
    expect(result.data?.targets).toEqual([
      expect.objectContaining({ classId: 'new', name: 'Hand-Built Clay', openSpots: 8, priceCents: 9000 }),
    ]);
  });

  it('moves the seat and the payment, and says so on both sides', async () => {
    const result = await move({ note: 'Owes $15' });
    expect(result.status).toBe(200);
    const newId = result.data!.registration.id;

    const original = await getFirestoreDoc('registrations', 'reg-1');
    expect(original).toMatchObject({
      status: 'cancelled',
      squarePaymentId: 'pay-move-1',
      movedToRegistrationId: newId,
      movedToClassId: 'new',
      notes: 'Left-handed',
    });
    expect(original?.['refundedAt']).toBeUndefined();
    expect(original?.['staffNotes']).toMatch(/^Moved to Hand-Built Clay \(.*Owes \$15$/);

    const created = await getFirestoreDoc('registrations', newId);
    expect(created).toMatchObject({
      classId: 'new',
      status: 'confirmed',
      squarePaymentId: 'pay-move-1',
      confirmationNumber: 'MS-MOVE22',
      pricePaidCents: 7950,
      fbc: 'fb.1.1.click',
      movedFromRegistrationId: 'reg-1',
      movedFromClassId: 'old',
      notes: 'Left-handed',
    });
    // The old class's reminder must not stand in for the new class's.
    expect(created).not.toHaveProperty('reminderSentForSessions');
    expect(created).not.toHaveProperty('reminderSentAt');

    const read = async (id: string) =>
      (
        await callFunction<{ id: string }, GetRegistrationResponse>({
          functionName: 'registrations/getRegistration',
          data: { id },
          idToken: admin.idToken,
        })
      ).data!;
    expect((await read('reg-1')).activity).toEqual([
      expect.objectContaining({ type: 'moved-to', otherRegistrationId: newId, actorEmail: admin.email }),
    ]);
    expect((await read(newId)).activity).toEqual([
      expect.objectContaining({ type: 'moved-from', otherRegistrationId: 'reg-1', actorEmail: admin.email }),
    ]);
  });

  it('emails the customer once, or not at all when asked not to', async () => {
    const result = await move({});
    expect(result.data?.emailed).toBe(true);
    const mails = await moveMails();
    expect(mails).toHaveLength(1);
    expect(mails[0].data).toMatchObject({
      to: 'robin@example.com',
      message: { subject: 'Your spot is reserved: Hand-Built Clay' },
    });

    await setFirestoreDoc('registrations', 'reg-2', registration('old', { squarePaymentId: 'pay-2' }));
    expect((await move({ id: 'reg-2', emailCustomer: false })).data?.emailed).toBe(false);
    expect(await moveMails()).toHaveLength(1);
  });

  it('makes one move out of a double click', async () => {
    const results = await Promise.all([move({}), move({}), move({})]);
    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(new Set(results.map((r) => r.data!.registration.id)).size).toBe(1);
    expect(await holding('new')).toHaveLength(1);
    expect(await moveMails()).toHaveLength(1);
  });

  it('gives the last seat to one of two moves', async () => {
    await setFirestoreDoc('classes', 'new', klass('Hand-Built Clay', 14, { capacity: 1 }));
    await setFirestoreDoc('registrations', 'reg-2', registration('old', { squarePaymentId: 'pay-2' }));
    const results = await Promise.all([move({}), move({ id: 'reg-2' })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(message(results.find((r) => r.status === 400)!)).toMatch(/class is full/);
    expect(await holding('new')).toHaveLength(1);
    // The one that lost still has its place on the original class.
    expect(await holding('old')).toHaveLength(1);
  });

  it('needs room for every spot on the registration', async () => {
    await setFirestoreDoc('classes', 'new', klass('Hand-Built Clay', 14, { capacity: 2 }));
    await setFirestoreDoc('registrations', 'reg-1', registration('old', { quantity: 3 }));
    const result = await move({});
    expect(result.status).toBe(400);
    expect(message(result)).toMatch(/has 2 open spots, and this registration needs 3/);
    expect(await holding('old')).toHaveLength(1);
  });

  it('is not a second sale, while a new registration still is one', async () => {
    const metaUrl = EMULATOR_CONFIG.metaCapiMockServerUrl;
    const purchasesFor = async (contentId: string): Promise<number> => {
      const body = (await (await fetch(`${metaUrl}/_mock/requests`)).json()) as {
        requests: { body?: { data?: { event_name: string; custom_data?: { content_ids?: string[] } }[] } }[];
      };
      return body.requests
        .flatMap((r) => r.body?.data ?? [])
        .filter((e) => e.event_name === 'Purchase' && e.custom_data?.content_ids?.includes(contentId))
        .length;
    };
    await setFirestoreDoc('classes', 'move-target', klass('Weaving', 14));
    expect((await move({ targetClassId: 'move-target' })).status).toBe(200);
    // Written after the move, so once it is reported the move's own trigger
    // has had its turn too.
    await setFirestoreDoc('registrations', 'reg-new-sale', registration('move-new-sale'));
    await expect.poll(() => purchasesFor('move-new-sale'), { timeout: 30_000 }).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(await purchasesFor('move-target')).toBe(0);
  });
});

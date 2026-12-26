/**
 * One payment, two classes: after a registration is moved, only the new
 * class's instructor is paid for it, whatever state the original class's
 * statement was in. The move is the real route, then the calendar is moved on
 * by rewriting the new class's date.
 */
import {
  ADMIN_USER,
  callFunction,
  clearAuthEmulator,
  clearFirestoreEmulator,
  createTestUser,
  setFirestoreDoc,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import type {
  GenerateClassInstructorStatementResponse,
  GetClassInstructorStatementResponse,
  MoveRegistrationResponse,
  PreviewClassInstructorPayoutsResponse,
} from '@maple/ts/firebase/api-types';

const DAY = 24 * 60 * 60 * 1000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);
const now = new Date();

const klass = (name: string, instructorId: string, at: Date) => ({
  name,
  description: 'A class.',
  instructorId,
  sessions: [{ dateTime: at }],
  // The class list is sorted by it, so a class without it is never listed.
  firstSessionAt: at,
  durationMinutes: 60,
  capacity: 8,
  priceCents: 10000,
  skillLevel: 'all-levels',
  status: 'published',
  createdAt: now,
  updatedAt: now,
});

describe('payouts after a registration is moved', () => {
  let admin: TestUser;

  async function call<Res>(functionName: string, data: unknown): Promise<Res> {
    const result = await callFunction<unknown, Res>({
      functionName,
      data,
      idToken: admin.idToken,
    });
    expect(result.status, `${functionName}: ${JSON.stringify(result.error)}`).toBe(200);
    return result.data as Res;
  }
  const generate = async (instructorId: string) =>
    (
      await call<GenerateClassInstructorStatementResponse>(
        'payouts/generateClassInstructorStatement',
        { instructorId }
      )
    ).statement;
  const owed = async (instructorId: string) =>
    (
      await call<PreviewClassInstructorPayoutsResponse>('payouts/previewClassInstructorPayouts', {})
    ).previews.find((p) => p.instructorId === instructorId);
  /** Move reg-1 to Weaving, then let Weaving happen. */
  const moveAndTeach = async () => {
    const { registration } = await call<MoveRegistrationResponse>(
      'registrations/moveRegistration',
      { id: 'reg-1', targetClassId: 'weaving', emailCustomer: false }
    );
    await setFirestoreDoc('classes', 'weaving', klass('Weaving', 'inst-weave', inDays(-1)));
    return registration;
  };

  beforeAll(async () => {
    await clearAuthEmulator();
    admin = await createTestUser(ADMIN_USER.email, ADMIN_USER.password);
  });

  beforeEach(async () => {
    await clearFirestoreEmulator();
    await setFirestoreDoc('admins', admin.uid, { userId: admin.uid, email: admin.email });
    for (const [id, name] of [
      ['inst-glass', 'Glass Instructor'],
      ['inst-weave', 'Weaving Instructor'],
    ]) {
      await setFirestoreDoc('instructors', id, {
        name,
        email: `${id}@example.com`,
        status: 'active',
        payRate: 0.8,
        payRateType: 'percentage',
        createdAt: now,
        updatedAt: now,
      });
    }
    await setFirestoreDoc('classes', 'glass', klass('Stained Glass', 'inst-glass', inDays(-3)));
    await setFirestoreDoc('classes', 'weaving', klass('Weaving', 'inst-weave', inDays(7)));
    await setFirestoreDoc('registrations', 'reg-1', {
      classId: 'glass',
      customerEmail: 'robin@example.com',
      customerName: 'Robin Ashfield',
      quantity: 1,
      pricePaidCents: 10600,
      subtotalCents: 10000,
      taxAmountCents: 600,
      taxRatePercent: 6,
      squarePaymentId: 'pay-1',
      status: 'confirmed',
      source: 'web',
      createdAt: now,
      updatedAt: now,
    });
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  it('pays the new class only', async () => {
    expect(await owed('inst-glass')).toMatchObject({ owedCents: 8000 });
    const registration = await moveAndTeach();
    expect(await owed('inst-glass')).toBeUndefined();
    expect(await owed('inst-weave')).toMatchObject({ owedCents: 8000 });
    expect((await generate('inst-weave')).entryIds).toEqual([
      `class-session_${registration.id}_0`,
    ]);
  });

  it('marks a statement already made for the original class out of date', async () => {
    const statement = await generate('inst-glass');
    await moveAndTeach();
    const { staleReasons } = await call<GetClassInstructorStatementResponse>(
      'payouts/getClassInstructorStatement',
      { id: statement.id }
    );
    expect(staleReasons).toEqual([
      expect.objectContaining({ kind: 'registration-no-longer-earns', registrationId: 'reg-1', moved: true }),
    ]);
  });

  it('takes the share back on the next statement when the original class was already paid', async () => {
    const statement = await generate('inst-glass');
    await call('payouts/markClassInstructorStatementPaid', {
      id: statement.id,
      paidOn: `${now.getUTCFullYear()}-06-15`,
      paymentMethod: 'payroll',
    });
    await moveAndTeach();
    expect(await owed('inst-glass')).toMatchObject({
      adjustmentsCents: -8000,
      adjustments: [expect.objectContaining({ kind: 'moved', registrationId: 'reg-1' })],
    });
    expect(await owed('inst-weave')).toMatchObject({ owedCents: 8000 });
  });
});

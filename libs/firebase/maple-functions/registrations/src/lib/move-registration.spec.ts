import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What a move writes and refuses. The transaction itself (two clicks at once,
 * the last seat) is proven against the emulator in
 * `apps/functions-integration-tests-registration`. All people are invented.
 */
type Data = Record<string, unknown>;
const mocks = vi.hoisted(() => ({
  docs: {} as Record<string, Record<string, unknown>>,
  classes: {} as Record<string, Record<string, unknown>>,
  seated: [] as number[],
  written: {} as Record<string, Record<string, unknown>>,
  held: false,
}));

vi.mock('@maple/firebase/functions', () => {
  const fail = (message: string): never => {
    throw new Error(message);
  };
  return {
    isE2ETestEmail: (email: string) => email.endsWith('.test'),
    throwFailedPrecondition: fail,
    throwInvalidArgument: fail,
    throwNotFound: (entity: string, id: string) => fail(`${entity} ${id} not found`),
  };
});

vi.mock('@maple/firebase/database', () => {
  const read = (id: string) => mocks.docs[id] && { id, ...mocks.docs[id] };
  const write = (ref: { id: string; path: string }, data: Data) => {
    mocks.written[`${ref.path}/${ref.id}`] = data;
    if (ref.path === 'registrations') {
      mocks.docs[ref.id] = { ...mocks.docs[ref.id], ...data };
    }
  };
  const tx = {
    get: async (ref: { id?: string }) =>
      ref.id
        ? { id: ref.id, data: () => mocks.docs[ref.id as string] }
        : { docs: mocks.seated.map((quantity) => ({ data: () => ({ quantity }) })) },
    set: write,
    update: write,
  };
  const query = { where: () => query };
  return {
    getDb: () => ({
      runTransaction: (fn: (t: typeof tx) => unknown) => fn(tx),
      collection: (path: string) => ({ doc: (id: string) => ({ id, path }) }),
    }),
    ClassRepository: {
      findById: async (id: string) => mocks.classes[id],
      findAll: async () => Object.values(mocks.classes),
    },
    RegistrationActivityRepository: {
      newEntryRef: (id: string) => ({ id, path: 'activity' }),
    },
    RegistrationRepository: {
      findById: async (id: string) => read(id),
      isCancellationHeld: async () => mocks.held,
      getDocRef: (id = 'reg-new') => ({ id, path: 'registrations' }),
      getCollectionRef: () => query,
      fromSnapshot: (snap: { id: string }) => read(snap.id),
      countByClassId: async (id: string) => Number(mocks.classes[id]['taken'] ?? 0),
    },
  };
});

import { getRegistrationMoveTargets } from './get-registration-move-targets';
import { moveRegistration } from './move-registration';

const DAY = 24 * 60 * 60 * 1000;
const inDays = (n: number) => new Date(Date.now() + n * DAY);
const klass = (id: string, days: number, overrides: Data = {}): Data => ({
  id,
  name: `Class ${id}`,
  status: 'published',
  capacity: 4,
  priceCents: 5000,
  durationMinutes: 120,
  sessions: [{ dateTime: inDays(days) }],
  ...overrides,
});
const staff = { uid: 'uid-1', email: 'staff@example.com' } as never;
const request = { id: 'reg-1', targetClassId: 'new', emailCustomer: true };
const move = (overrides: Data = {}) =>
  moveRegistration({ ...request, ...overrides } as never, staff);

beforeEach(() => {
  mocks.written = {};
  mocks.seated = [];
  mocks.held = false;
  // The original class is over: the make-up case.
  mocks.classes = { old: klass('old', -3), new: klass('new', 10) };
  mocks.docs = {
    'reg-1': {
      classId: 'old',
      customerName: 'Robin Ashfield',
      customerEmail: 'robin@example.com',
      quantity: 2,
      additionalAttendees: [{ name: 'Sam' }],
      pricePaidCents: 10600,
      subtotalCents: 10000,
      squarePaymentId: 'pay-1',
      confirmationNumber: 'MS-ABC234',
      source: 'web',
      fbc: 'fb.1.click',
      gaClientId: '1.2',
      notes: 'Left-handed',
      staffNotes: 'Called',
      status: 'confirmed',
      createdAt: new Date('2026-11-01T00:00:00Z'),
      noteAlertSentAt: new Date('2026-11-01T00:00:00Z'),
      confirmationSentAt: new Date('2026-11-01T00:00:00Z'),
      reminderSentAt: inDays(-3),
      reminderSentForSessions: { x: inDays(-3) },
      cancellationRequestedAt: inDays(-20),
    },
  };
});

describe('moveRegistration', () => {
  it('gives the new registration everything about the purchase and nothing about the old class', async () => {
    const before = { ...mocks.docs['reg-1'] };
    const { original, registration, emailed } = await move();
    const created = mocks.written['registrations/reg-new'];

    expect(created).toMatchObject({
      classId: 'new',
      status: 'confirmed',
      movedFromRegistrationId: 'reg-1',
      movedFromClassId: 'old',
    });
    for (const field of [
      'customerEmail', 'quantity', 'additionalAttendees', 'pricePaidCents', 'subtotalCents',
      'squarePaymentId', 'confirmationNumber', 'source', 'fbc', 'gaClientId', 'notes', 'createdAt',
      'noteAlertSentAt',
    ]) {
      expect(created[field], field).toEqual(before[field]);
    }
    for (const field of [
      'confirmationSentAt', 'reminderSentAt', 'reminderSentForSessions', 'cancellationRequestedAt',
    ]) {
      expect(created, field).not.toHaveProperty(field);
    }
    expect(original).toMatchObject({
      status: 'cancelled',
      movedToRegistrationId: 'reg-new',
      movedToClassId: 'new',
      movedAt: expect.any(Date),
      notes: 'Left-handed',
    });
    expect(registration.id).toBe('reg-new');
    expect(emailed).toBe(true);
  });

  it('records who moved it on both sides, in staff notes and the history', async () => {
    const { original, registration } = await move({ note: 'Owes $10' });
    expect(original.staffNotes).toMatch(/^Called\n\nMoved to Class new \(.*by staff@example\.com.*Owes \$10$/s);
    expect(registration.staffNotes).toMatch(/^Called\n\nMoved from Class old \(.*Owes \$10$/s);
    expect(mocks.written['activity/reg-1']).toMatchObject({
      type: 'moved-to',
      actorUid: 'uid-1',
      actorEmail: 'staff@example.com',
      fromStatus: 'confirmed',
      toStatus: 'cancelled',
      otherRegistrationId: 'reg-new',
      otherClassId: 'new',
    });
    expect(mocks.written['activity/reg-new']).toMatchObject({
      type: 'moved-from',
      otherRegistrationId: 'reg-1',
      otherClassId: 'old',
    });
  });

  it('emails the customer only when asked, and only at a real address', async () => {
    await move();
    expect(mocks.written['mail/registration-moved-reg-new']).toMatchObject({
      to: 'robin@example.com',
      message: { subject: 'Your spots are reserved: Class new' },
    });

    for (const [email, emailCustomer] of [
      ['robin@example.com', false],
      ['', true],
      ['robin@e2e.test', true],
    ]) {
      mocks.docs = {
        'reg-1': { ...mocks.docs['reg-1'], status: 'confirmed', movedToRegistrationId: undefined, customerEmail: email },
      };
      mocks.written = {};
      expect((await move({ emailCustomer })).emailed).toBe(false);
      expect(Object.keys(mocks.written).some((k) => k.startsWith('mail/'))).toBe(false);
    }
  });

  it('answers a second request for the same move with the first result, writing nothing', async () => {
    await move();
    mocks.written = {};
    const again = await move();
    expect(again).toMatchObject({ registration: { id: 'reg-new' }, emailed: false });
    expect(mocks.written).toEqual({});

    mocks.classes['third'] = klass('third', 12);
    await expect(move({ targetClassId: 'third' })).rejects.toThrow('already moved');
  });

  it('waits for a cancellation that is under way, which may be refunding it', async () => {
    mocks.held = true;
    await expect(move()).rejects.toThrow('cancelling this registration right now');
    expect(mocks.written).toEqual({});
  });

  it('needs room for every spot, and writes nothing without it', async () => {
    mocks.seated = [1, 2];
    await expect(move()).rejects.toThrow('has 1 open spot, and this registration needs 2');
    expect(mocks.written).toEqual({});
  });

  it.each([
    [{ status: 'pending' }, 'not been paid'],
    [{ status: 'refunded' }, 'already refunded'],
    [{ status: 'cancelled' }, 'already cancelled'],
    [{ slotStart: new Date() }, 'private group hour'],
    [{ classId: 'new' }, 'already on that class'],
  ])('refuses a registration with %o', async (overrides, message) => {
    Object.assign(mocks.docs['reg-1'], overrides);
    await expect(move()).rejects.toThrow(message);
    expect(mocks.written).toEqual({});
  });

  it.each([
    [{ id: '' }, 'Registration ID is required'],
    [{ targetClassId: '' }, 'Choose a class'],
    [{ emailCustomer: 'yes' }, 'true or false'],
    [{ note: 5 }, 'must be text'],
    [{ note: 'x'.repeat(501) }, '500 characters'],
    [{ id: 'nope' }, 'Registration nope not found'],
    [{ targetClassId: 'nope' }, 'Class nope not found'],
  ])('rejects %o', async (overrides, message) => {
    await expect(move(overrides)).rejects.toThrow(message);
  });
});

describe('getRegistrationMoveTargets', () => {
  it('offers upcoming seat classes with room for the whole registration, soonest first', async () => {
    mocks.classes = {
      old: klass('old', 5),
      far: klass('far', 20),
      near: klass('near', 2, { taken: 2, sessions: [{ dateTime: inDays(9) }, { dateTime: inDays(2) }] }),
      oneLeft: klass('oneLeft', 4, { taken: 3 }),
      started: klass('started', -1),
      draft: klass('draft', 4, { status: 'draft' }),
      hours: klass('hours', 4, { format: 'privateHours' }),
    };
    const { targets } = await getRegistrationMoveTargets({ id: 'reg-1' });
    expect(targets.map((t) => t.classId)).toEqual(['near', 'far']);
    expect(targets[0]).toMatchObject({ name: 'Class near', openSpots: 2, sessionCount: 2, priceCents: 5000 });
  });

  it('refuses a registration that cannot move', async () => {
    mocks.docs['reg-1']['status'] = 'refunded';
    await expect(getRegistrationMoveTargets({ id: 'reg-1' })).rejects.toThrow('already refunded');
    await expect(getRegistrationMoveTargets({ id: 'nope' })).rejects.toThrow('not found');
    await expect(getRegistrationMoveTargets({ id: '' })).rejects.toThrow('required');
  });
});

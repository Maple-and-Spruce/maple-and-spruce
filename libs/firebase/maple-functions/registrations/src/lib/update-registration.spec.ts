import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * The customer's note stays as they wrote it; staff notes are their own
 * field (#326). All people are invented.
 */
const mocks = vi.hoisted(() => ({
  findById: vi.fn(),
  update: vi.fn(),
  record: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  RegistrationRepository: { findById: mocks.findById, update: mocks.update },
  RegistrationActivityRepository: { record: mocks.record },
}));

vi.mock('@maple/firebase/functions', () => {
  class HttpsError extends Error {
    constructor(
      public code: string,
      message: string,
      public details?: unknown
    ) {
      super(message);
    }
  }
  return {
    // Hand back the handler so it can be called directly.
    throwFailedPrecondition: (message: string) => {
      throw new HttpsError('failed-precondition', message);
    },
    throwInvalidArgument: (message: string) => {
      throw new HttpsError('invalid-argument', message);
    },
    throwNotFound: (entity: string, id: string) => {
      throw new HttpsError('not-found', `${entity} ${id} not found`);
    },
    throwValidationError: (errors: unknown) => {
      throw new HttpsError('invalid-argument', 'Validation failed', errors);
    },
  };
});

import { updateRegistration } from './update-registration';

type Handler = (data: Record<string, unknown>) => Promise<unknown>;
const handler = updateRegistration as unknown as (
  data: Record<string, unknown>,
  context: unknown
) => Promise<unknown>;
const call: Handler = (data) =>
  handler(data, { uid: 'uid-1', email: 'staff@example.com' });

const existing = {
  id: 'reg-1',
  classId: 'cls-1',
  customerName: 'Robin Ashfield',
  customerEmail: 'robin@example.com',
  quantity: 1,
  status: 'confirmed',
  notes: 'Left-handed',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findById.mockResolvedValue(existing);
  mocks.update.mockImplementation(async (input: Record<string, unknown>) => ({
    ...existing,
    ...input,
  }));
});

describe('updateRegistration', () => {
  it('keeps a status change in the history, with who made it', async () => {
    await call({ id: 'reg-1', status: 'no-show' });
    expect(mocks.record).toHaveBeenCalledWith('reg-1', {
      type: 'status-changed',
      at: expect.any(Date),
      fromStatus: 'confirmed',
      toStatus: 'no-show',
      actorUid: 'uid-1',
      actorEmail: 'staff@example.com',
    });
  });

  it('will not bring back a registration that was moved to another class', async () => {
    mocks.findById.mockResolvedValue({
      ...existing,
      status: 'cancelled',
      movedToRegistrationId: 'reg-2',
    });
    await expect(call({ id: 'reg-1', status: 'confirmed' })).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    expect(mocks.update).not.toHaveBeenCalled();
    // Its staff notes can still be edited.
    await call({ id: 'reg-1', staffNotes: 'Paid the difference in cash' });
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  it('adds nothing to the history when the status stays the same', async () => {
    await call({ id: 'reg-1', status: 'confirmed', staffNotes: 'x' });
    expect(mocks.record).not.toHaveBeenCalled();
  });

  it("refuses to change the customer's note", async () => {
    await expect(call({ id: 'reg-1', notes: 'Rewritten by staff' })).rejects.toMatchObject({
      code: 'invalid-argument',
      message: expect.stringMatching(/customer's note can't be changed/),
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('saves staff notes and leaves the customer note alone', async () => {
    const result = (await call({ id: 'reg-1', staffNotes: 'Called, end seat saved' })) as {
      registration: typeof existing & { staffNotes?: string };
    };
    expect(mocks.update).toHaveBeenCalledWith({ id: 'reg-1', staffNotes: 'Called, end seat saved' });
    expect(result.registration).toMatchObject({
      notes: 'Left-handed',
      staffNotes: 'Called, end seat saved',
    });
  });

  it('rejects staff notes over 2000 characters', async () => {
    await expect(call({ id: 'reg-1', staffNotes: 'x'.repeat(2001) })).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('clears staff notes with an empty string', async () => {
    await call({ id: 'reg-1', staffNotes: '' });
    expect(mocks.update).toHaveBeenCalledWith({ id: 'reg-1', staffNotes: '' });
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  doc: vi.fn(),
  set: vi.fn(),
  get: vi.fn(),
  collectionGet: vi.fn(),
  collectionGroupGet: vi.fn(),
  batchUpdate: vi.fn(),
  txGetAll: vi.fn(),
  txUpdate: vi.fn(),
  batchSet: vi.fn(),
  batchDelete: vi.fn(),
  batchCommit: vi.fn(),
}));

vi.mock('./utilities/database.config', () => {
  const subDocRef = {
    get: mocks.get,
    set: mocks.set,
  };
  const subCollection = {
    doc: mocks.doc.mockReturnValue(subDocRef),
    get: mocks.collectionGet,
  };
  const classDoc = {
    collection: () => subCollection,
  };
  const collection = {
    doc: () => classDoc,
  };
  const db = {
    collection: () => collection,
    collectionGroup: () => ({ get: mocks.collectionGroupGet }),
    batch: () => ({
      delete: mocks.batchDelete,
      set: mocks.batchSet,
      update: mocks.batchUpdate,
      commit: mocks.batchCommit,
    }),
    runTransaction: (run: (tx: unknown) => unknown) =>
      run({ getAll: mocks.txGetAll, update: mocks.txUpdate }),
  };
  return {
    getDb: () => db,
    db,
    toDate: (value: unknown): Date => {
      if (value instanceof Date) return value;
      if (typeof value === 'string') return new Date(value);
      return new Date(0);
    },
  };
});

import {
  ClassWaitlistRepository,
  emailKey,
  waitlistEntryId,
} from './class-waitlist.repository';

describe('emailKey', () => {
  it('lowercases and trims', () => {
    expect(emailKey('  Alice@Example.com  ')).toBe('alice@example.com');
  });
});

describe('waitlistEntryId', () => {
  it('is the lowercased email when waiting on the whole class or any hour', () => {
    expect(waitlistEntryId(' Robin@Example.com ')).toBe('robin@example.com');
  });

  it('appends the hour in epoch ms when waiting on one hour', () => {
    const hour = new Date('2030-12-07T18:00:00Z');
    expect(waitlistEntryId('Robin@Example.com', hour)).toBe(
      `robin@example.com__${hour.getTime()}`
    );
  });

  it('gives different ids for different hours of the same address', () => {
    const a = waitlistEntryId('robin@example.com', new Date('2030-12-07T18:00:00Z'));
    const b = waitlistEntryId('robin@example.com', new Date('2030-12-07T19:00:00Z'));
    expect(a).not.toBe(b);
    expect(a).not.toBe(waitlistEntryId('robin@example.com'));
  });
});

describe('ClassWaitlistRepository.add', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.doc.mockClear();
    // re-prime since clearAllMocks wipes the implementation
    mocks.doc.mockReturnValue({ get: mocks.get, set: mocks.set });
  });

  it('creates a new entry and returns created=true', async () => {
    mocks.get.mockResolvedValue({ exists: false });
    mocks.set.mockResolvedValue(undefined);

    const result = await ClassWaitlistRepository.add({
      classId: 'class-1',
      email: 'Alice@Example.com',
    });

    expect(result.created).toBe(true);
    expect(result.entry.email).toBe('Alice@Example.com');
    expect(result.entry.id).toBe('alice@example.com');
    expect(mocks.set).toHaveBeenCalledOnce();
    expect(mocks.doc).toHaveBeenCalledWith('alice@example.com');
  });

  it('stores the hour and keys the doc by email and hour', async () => {
    mocks.get.mockResolvedValue({ exists: false });
    mocks.set.mockResolvedValue(undefined);
    const hour = new Date('2030-12-07T18:00:00Z');

    const result = await ClassWaitlistRepository.add({
      classId: 'class-1',
      email: 'Robin@Example.com',
      slotStart: hour,
    });

    const id = `robin@example.com__${hour.getTime()}`;
    expect(mocks.doc).toHaveBeenCalledWith(id);
    expect(mocks.set).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'Robin@Example.com', slotStart: hour })
    );
    expect(result.entry).toMatchObject({ id, slotStart: hour });
  });

  it('writes no slotStart field for a whole-class entry', async () => {
    mocks.get.mockResolvedValue({ exists: false });
    mocks.set.mockResolvedValue(undefined);

    await ClassWaitlistRepository.add({
      classId: 'class-1',
      email: 'robin@example.com',
    });

    expect(mocks.set.mock.calls[0]?.[0]).not.toHaveProperty('slotStart');
  });

  it('returns existing entry without writing when email already on list', async () => {
    const existingDate = new Date('2026-01-01');
    mocks.get.mockResolvedValue({
      exists: true,
      data: () => ({
        email: 'alice@example.com',
        createdAt: existingDate,
      }),
    });

    const result = await ClassWaitlistRepository.add({
      classId: 'class-1',
      email: 'alice@example.com',
    });

    expect(result.created).toBe(false);
    expect(result.entry.createdAt).toEqual(existingDate);
    expect(mocks.set).not.toHaveBeenCalled();
  });
});

describe('ClassWaitlistRepository after a spot opened', () => {
  const told = {
    id: 'alice@example.com',
    exists: true,
    data: () => ({
      email: 'alice@example.com',
      createdAt: new Date('2026-01-01'),
      notifiedAt: new Date('2026-01-05'),
      followedUpAt: new Date('2026-01-06'),
    }),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.doc.mockReturnValue({ get: mocks.get, set: mocks.set });
  });

  it('no longer lists them as waiting', async () => {
    mocks.collectionGet.mockResolvedValue({ docs: [told] });
    expect(await ClassWaitlistRepository.findByClassId('class-1')).toEqual([]);
  });

  it('lets them join again as a fresh signup', async () => {
    mocks.get.mockResolvedValue(told);
    const result = await ClassWaitlistRepository.add({
      classId: 'class-1',
      email: 'alice@example.com',
    });
    expect(result.created).toBe(true);
    // A full overwrite: neither stamp carries over.
    expect(Object.keys(mocks.set.mock.calls[0][0]).sort()).toEqual(['createdAt', 'email']);
  });
});

describe('ClassWaitlistRepository.findByClassId', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('maps Firestore docs to ClassWaitlistEntry shape', async () => {
    const createdAt = new Date('2026-02-01');
    mocks.collectionGet.mockResolvedValue({
      docs: [
        {
          id: 'alice@example.com',
          exists: true,
          data: () => ({ email: 'alice@example.com', createdAt }),
        },
        {
          id: 'bob@example.com',
          exists: true,
          data: () => ({ email: 'bob@example.com', createdAt }),
        },
      ],
    });

    const result = await ClassWaitlistRepository.findByClassId('class-1');

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      id: 'alice@example.com',
      classId: 'class-1',
      email: 'alice@example.com',
      createdAt,
    });
  });

  it('reads slotStart back for an entry waiting on one hour', async () => {
    const createdAt = new Date('2026-02-01');
    const hour = new Date('2030-12-07T18:00:00Z');
    mocks.collectionGet.mockResolvedValue({
      docs: [
        {
          id: `robin@example.com__${hour.getTime()}`,
          exists: true,
          data: () => ({ email: 'robin@example.com', slotStart: hour, createdAt }),
        },
        {
          id: 'sam@example.com',
          exists: true,
          data: () => ({ email: 'sam@example.com', createdAt }),
        },
      ],
    });

    const result = await ClassWaitlistRepository.findByClassId('class-1');

    expect(result[0]?.slotStart).toEqual(hour);
    expect(result[1]?.slotStart).toBeUndefined();
  });

  it('returns empty array when no entries', async () => {
    mocks.collectionGet.mockResolvedValue({ docs: [] });
    const result = await ClassWaitlistRepository.findByClassId('class-1');
    expect(result).toEqual([]);
  });
});

describe('ClassWaitlistRepository.countsByClass', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // A `waitlist` collection-group doc: `<topCollection>/<parentId>/waitlist/<id>`.
  const groupDoc = (
    topCollection: string,
    parentId: string,
    data: Record<string, unknown> = {}
  ) => ({
    id: 'robin@example.com',
    exists: true,
    data: () => ({ email: 'robin@example.com', createdAt: new Date(0), ...data }),
    ref: {
      parent: {
        // the waitlist subcollection; its parent is the class/section doc
        parent: { id: parentId, parent: { id: topCollection } },
      },
    },
  });

  it('tallies per class and excludes the Music Together waitlist', async () => {
    mocks.collectionGroupGet.mockResolvedValue({
      docs: [
        groupDoc('classes', 'class-1'),
        groupDoc('classes', 'class-1'),
        groupDoc('classes', 'class-2'),
        // Already told a spot opened: no longer waiting.
        groupDoc('classes', 'class-2', { notifiedAt: new Date(1) }),
        // Same `waitlist` subcollection name under MT — must NOT be counted.
        groupDoc('musicTogetherSections', 'section-9'),
      ],
    });

    const result = await ClassWaitlistRepository.countsByClass();

    expect(result).toEqual({ 'class-1': 2, 'class-2': 1 });
    expect(result['section-9']).toBeUndefined();
  });

  it('findAllSignups keeps notified signups and leaves Music Together out', async () => {
    mocks.collectionGroupGet.mockResolvedValue({
      docs: [
        groupDoc('classes', 'class-1'),
        groupDoc('classes', 'class-2', {
          notifiedAt: new Date(1),
          followedUpAt: new Date(2),
        }),
        groupDoc('musicTogetherSections', 'section-9'),
      ],
    });
    const result = await ClassWaitlistRepository.findAllSignups();
    expect(result.map((e) => e.classId)).toEqual(['class-1', 'class-2']);
    expect(result[1]).toMatchObject({
      notifiedAt: new Date(1),
      followedUpAt: new Date(2),
    });
  });

  it('returns an empty map when no waitlists exist', async () => {
    mocks.collectionGroupGet.mockResolvedValue({ docs: [] });
    expect(await ClassWaitlistRepository.countsByClass()).toEqual({});
  });
});

describe('ClassWaitlistRepository.markNotified', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.doc.mockImplementation((id: string) => ({ id }));
  });

  it('stamps each entry in one batch and deletes nothing', async () => {
    const at = new Date('2030-01-01');
    await ClassWaitlistRepository.markNotified('class-1', ['a', 'b'], at);
    expect(mocks.batchUpdate.mock.calls).toEqual([
      [{ id: 'a' }, { notifiedAt: at }],
      [{ id: 'b' }, { notifiedAt: at }],
    ]);
    expect(mocks.batchCommit).toHaveBeenCalledOnce();
    expect(mocks.batchDelete).not.toHaveBeenCalled();
  });

  it('does nothing for an empty list', async () => {
    await ClassWaitlistRepository.markNotified('class-1', [], new Date());
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });
});

describe('ClassWaitlistRepository.claimFollowUp', () => {
  const signups = [
    { classId: 'class-1', id: 'a' },
    { classId: 'class-2', id: 'a' },
  ];
  const at = new Date('2030-01-01');
  const snap = (data: Record<string, unknown>) => ({ exists: true, data: () => data });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.doc.mockImplementation((id: string) => ({ id }));
  });

  it('stamps every signup when none is claimed', async () => {
    mocks.txGetAll.mockResolvedValue([snap({}), snap({})]);
    expect(await ClassWaitlistRepository.claimFollowUp(signups, at)).toBe(true);
    expect(mocks.txUpdate).toHaveBeenCalledTimes(2);
    expect(mocks.txUpdate).toHaveBeenCalledWith({ id: 'a' }, { followedUpAt: at });
  });

  it('claims nothing when any signup already had its email or is gone', async () => {
    mocks.txGetAll.mockResolvedValue([snap({}), snap({ followedUpAt: at })]);
    expect(await ClassWaitlistRepository.claimFollowUp(signups, at)).toBe(false);
    mocks.txGetAll.mockResolvedValue([snap({}), { exists: false, data: () => undefined }]);
    expect(await ClassWaitlistRepository.claimFollowUp(signups, at)).toBe(false);
    expect(mocks.txUpdate).not.toHaveBeenCalled();
  });

  it('releases a claim on every signup', async () => {
    await ClassWaitlistRepository.releaseFollowUp(signups);
    expect(mocks.batchUpdate).toHaveBeenCalledTimes(2);
    expect(mocks.batchUpdate.mock.calls[0][1]).toHaveProperty('followedUpAt');
  });
});

describe('ClassWaitlistRepository.clearByClassId', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('batches deletes for every entry and commits', async () => {
    const refA = { id: 'alice@example.com' };
    const refB = { id: 'bob@example.com' };
    mocks.collectionGet.mockResolvedValue({
      empty: false,
      docs: [
        { ref: refA },
        { ref: refB },
      ],
    });
    mocks.batchCommit.mockResolvedValue(undefined);

    await ClassWaitlistRepository.clearByClassId('class-1');

    expect(mocks.batchDelete).toHaveBeenCalledTimes(2);
    expect(mocks.batchDelete).toHaveBeenCalledWith(refA);
    expect(mocks.batchDelete).toHaveBeenCalledWith(refB);
    expect(mocks.batchCommit).toHaveBeenCalledOnce();
  });

  it('does nothing when subcollection is empty', async () => {
    mocks.collectionGet.mockResolvedValue({ empty: true, docs: [] });
    await ClassWaitlistRepository.clearByClassId('class-1');
    expect(mocks.batchDelete).not.toHaveBeenCalled();
    expect(mocks.batchCommit).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the database config module
vi.mock('./utilities/database.config', () => ({
  db: {
    collection: vi.fn(),
    runTransaction: vi.fn(),
  },
  toDate: (value: unknown, fallback: Date = new Date()): Date => {
    if (value === null || value === undefined) return fallback;
    if (
      typeof value === 'object' &&
      value !== null &&
      'toDate' in value &&
      typeof (value as { toDate: unknown }).toDate === 'function'
    ) {
      return (value as { toDate: () => Date }).toDate();
    }
    if (value instanceof Date) return value;
    if (typeof value === 'string' || typeof value === 'number') {
      const parsed = new Date(value);
      return isNaN(parsed.getTime()) ? fallback : parsed;
    }
    return fallback;
  },
}));

import { RegistrationRepository } from './registration.repository';
import { db } from './utilities/database.config';

/** Helper: build a mock Firestore document snapshot */
function mockDocSnapshot(
  id: string,
  data: Record<string, unknown> | null
): {
  id: string;
  exists: boolean;
  data: () => Record<string, unknown> | undefined;
} {
  return {
    id,
    exists: data !== null,
    data: () => (data !== null ? data : undefined),
  };
}

/**
 * A transaction over doc `reg-1` holding `data`; returns the ref and the
 * transaction's update spy.
 */
function setupRegistrationTransaction(data: Record<string, unknown> | null) {
  const docRef = { id: 'reg-1' };
  const txUpdate = vi.fn();
  vi.mocked(db.collection).mockReturnValue({
    doc: vi.fn().mockReturnValue(docRef),
  } as unknown as ReturnType<typeof db.collection>);
  vi.mocked(db.runTransaction).mockImplementation((async (
    fn: (tx: unknown) => Promise<unknown>
  ) =>
    fn({
      get: vi.fn().mockResolvedValue(mockDocSnapshot('reg-1', data)),
      update: txUpdate,
    })) as unknown as typeof db.runTransaction);
  return { docRef, txUpdate };
}


/** Minimal registration data stored in Firestore */
function firestoreRegData(overrides: Record<string, unknown> = {}) {
  return {
    classId: 'class-1',
    customerEmail: 'alice@example.com',
    customerName: 'Alice',
    customerPhone: '555-1234',
    quantity: 1,
    pricePaidCents: 5300,
    subtotalCents: 5000,
    taxAmountCents: 300,
    taxRatePercent: 6,
    squarePaymentId: 'sq-pay-1',
    squareOrderId: 'sq-ord-1',
    squareReceiptUrl: 'https://squareup.com/receipt/1',
    discountCode: undefined,
    discountAmountCents: undefined,
    status: 'confirmed',
    source: 'web',
    notes: undefined,
    confirmationSentAt: new Date('2026-03-01'),
    reminderSentAt: undefined,
    createdAt: new Date('2026-02-01'),
    updatedAt: new Date('2026-02-02'),
    ...overrides,
  };
}

describe('RegistrationRepository', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── findAll ──────────────────────────────────────────────────────────

  describe('findAll', () => {
    function setupFindAll(
      docs: Array<{ id: string; data: Record<string, unknown> }>
    ) {
      const mockDocs = docs.map((d) => mockDocSnapshot(d.id, d.data));
      const mockGet = vi.fn().mockResolvedValue({ docs: mockDocs });
      const mockOrderBy = vi.fn().mockReturnValue({ get: mockGet });
      const mockWhere: ReturnType<typeof vi.fn> = vi.fn();
      // Allow chaining: collection().where().where().orderBy().get()
      const chainable = {
        where: mockWhere,
        orderBy: mockOrderBy,
        get: mockGet,
      };
      mockWhere.mockReturnValue(chainable);

      const mockCollection = vi.fn().mockReturnValue(chainable);
      vi.mocked(db.collection).mockImplementation(mockCollection);

      return { mockWhere, mockOrderBy, mockGet };
    }

    it('returns all registrations when no filters are provided', async () => {
      setupFindAll([
        { id: 'reg-1', data: firestoreRegData() },
        {
          id: 'reg-2',
          data: firestoreRegData({
            customerEmail: 'bob@example.com',
            customerName: 'Bob',
          }),
        },
      ]);

      const results = await RegistrationRepository.findAll();

      expect(results).toHaveLength(2);
      expect(results[0].id).toBe('reg-1');
      expect(results[1].id).toBe('reg-2');
    });

    it('applies classId filter when provided', async () => {
      const { mockWhere } = setupFindAll([]);

      await RegistrationRepository.findAll({ classId: 'class-42' });

      expect(mockWhere).toHaveBeenCalledWith('classId', '==', 'class-42');
    });

    it('applies customerEmail filter when provided', async () => {
      const { mockWhere } = setupFindAll([]);

      await RegistrationRepository.findAll({
        customerEmail: 'alice@example.com',
      });

      expect(mockWhere).toHaveBeenCalledWith(
        'customerEmail',
        '==',
        'alice@example.com'
      );
    });

    it('applies status filter when provided', async () => {
      const { mockWhere } = setupFindAll([]);

      await RegistrationRepository.findAll({ status: 'cancelled' });

      expect(mockWhere).toHaveBeenCalledWith('status', '==', 'cancelled');
    });

    it('applies source filter when provided', async () => {
      const { mockWhere } = setupFindAll([]);

      await RegistrationRepository.findAll({ source: 'pos' });

      expect(mockWhere).toHaveBeenCalledWith('source', '==', 'pos');
    });

    it('orders results by createdAt desc', async () => {
      const { mockOrderBy } = setupFindAll([]);

      await RegistrationRepository.findAll();

      expect(mockOrderBy).toHaveBeenCalledWith('createdAt', 'desc');
    });

    it('maps Firestore documents to Registration objects', async () => {
      setupFindAll([
        {
          id: 'reg-1',
          data: firestoreRegData({
            confirmationSentAt: new Date('2026-03-01T10:00:00Z'),
          }),
        },
      ]);

      const results = await RegistrationRepository.findAll();

      expect(results).toHaveLength(1);
      const reg = results[0];
      expect(reg.id).toBe('reg-1');
      expect(reg.classId).toBe('class-1');
      expect(reg.customerEmail).toBe('alice@example.com');
      expect(reg.status).toBe('confirmed');
      expect(reg.createdAt).toBeInstanceOf(Date);
      expect(reg.updatedAt).toBeInstanceOf(Date);
      expect(reg.confirmationSentAt).toBeInstanceOf(Date);
    });

    it('filters out docs that do not exist', async () => {
      // Simulate a doc with exists: false sneaking through
      const mockDocs = [
        mockDocSnapshot('reg-1', firestoreRegData()),
        mockDocSnapshot('reg-gone', null),
      ];
      const mockGet = vi.fn().mockResolvedValue({ docs: mockDocs });
      const mockOrderBy = vi.fn().mockReturnValue({ get: mockGet });
      const mockCollection = vi
        .fn()
        .mockReturnValue({ where: vi.fn().mockReturnThis(), orderBy: mockOrderBy, get: mockGet });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const results = await RegistrationRepository.findAll();
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe('reg-1');
    });
  });

  // ── findById ─────────────────────────────────────────────────────────

  describe('findById', () => {
    it('returns a registration when the document exists', async () => {
      const mockDoc = mockDocSnapshot('reg-1', firestoreRegData());
      const mockGet = vi.fn().mockResolvedValue(mockDoc);
      const mockDocFn = vi.fn().mockReturnValue({ get: mockGet });
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocFn });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const result = await RegistrationRepository.findById('reg-1');

      expect(result).toBeDefined();
      expect(result!.id).toBe('reg-1');
      expect(result!.customerEmail).toBe('alice@example.com');
      expect(mockDocFn).toHaveBeenCalledWith('reg-1');
    });

    it('reads back who a gift is for, and nothing for an ordinary one', async () => {
      const read = async (gift: unknown) => {
        const mockGet = vi
          .fn()
          .mockResolvedValue(mockDocSnapshot('reg-1', firestoreRegData({ gift })));
        const mockDocFn = vi.fn().mockReturnValue({ get: mockGet });
        vi.mocked(db.collection).mockImplementation(
          vi.fn().mockReturnValue({ doc: mockDocFn })
        );
        return (await RegistrationRepository.findById('reg-1'))?.gift;
      };
      const gift = {
        recipientName: 'Olive',
        recipientEmail: 'olive@example.com',
        message: 'Have fun!',
        sendTo: 'recipient',
        printToken: 'secret',
      };
      expect(await read(gift)).toEqual(gift);
      expect(await read({ recipientName: 'Olive', sendTo: 'buyer' })).toEqual({
        recipientName: 'Olive',
        sendTo: 'buyer',
      });
      expect(await read(null)).toBeUndefined();
      expect(await read(undefined)).toBeUndefined();
    });

    it('reads back what a gift card paid (#301)', async () => {
      const mockDoc = mockDocSnapshot(
        'reg-1',
        firestoreRegData({
          squareGiftCardPaymentId: 'gc-pay',
          giftCardId: 'gc-1',
          giftCardLast4: '4821',
          giftCardPaidCents: 2000,
          cardPaidCents: 3300,
          classCertificateCoverCents: 500,
        })
      );
      const mockGet = vi.fn().mockResolvedValue(mockDoc);
      vi.mocked(db.collection).mockImplementation(
        vi.fn().mockReturnValue({ doc: vi.fn().mockReturnValue({ get: mockGet }) })
      );

      const result = await RegistrationRepository.findById('reg-1');

      expect(result).toMatchObject({
        squareGiftCardPaymentId: 'gc-pay',
        giftCardId: 'gc-1',
        giftCardLast4: '4821',
        giftCardPaidCents: 2000,
        cardPaidCents: 3300,
        classCertificateCoverCents: 500,
      });
    });

    it('reads a card-only registration with no gift card fields', async () => {
      const mockGet = vi.fn().mockResolvedValue(
        mockDocSnapshot('reg-1', firestoreRegData({ classCertificateCoverCents: null }))
      );
      vi.mocked(db.collection).mockImplementation(
        vi.fn().mockReturnValue({ doc: vi.fn().mockReturnValue({ get: mockGet }) })
      );

      const result = await RegistrationRepository.findById('reg-1');

      expect(result!.squareGiftCardPaymentId).toBeUndefined();
      expect(result!.giftCardPaidCents).toBeUndefined();
      expect(result!.classCertificateCoverCents).toBeUndefined();
    });

    it('returns undefined when the document does not exist', async () => {
      const mockDoc = mockDocSnapshot('reg-missing', null);
      const mockGet = vi.fn().mockResolvedValue(mockDoc);
      const mockDocFn = vi.fn().mockReturnValue({ get: mockGet });
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocFn });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const result = await RegistrationRepository.findById('reg-missing');

      expect(result).toBeUndefined();
    });

    it('converts optional date fields correctly', async () => {
      const mockDoc = mockDocSnapshot(
        'reg-1',
        firestoreRegData({
          confirmationSentAt: new Date('2026-04-01'),
          reminderSentAt: new Date('2026-04-10'),
        })
      );
      const mockGet = vi.fn().mockResolvedValue(mockDoc);
      const mockDocFn = vi.fn().mockReturnValue({ get: mockGet });
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocFn });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const result = await RegistrationRepository.findById('reg-1');

      expect(result!.confirmationSentAt).toBeInstanceOf(Date);
      expect(result!.reminderSentAt).toBeInstanceOf(Date);
    });

    it("defaults source to 'web' for documents missing the field (back-compat)", async () => {
      const mockDoc = mockDocSnapshot(
        'reg-old',
        firestoreRegData({ source: undefined })
      );
      const mockGet = vi.fn().mockResolvedValue(mockDoc);
      const mockDocFn = vi.fn().mockReturnValue({ get: mockGet });
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocFn });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const result = await RegistrationRepository.findById('reg-old');

      expect(result!.source).toBe('web');
    });

    it("reads source as 'pos' when set", async () => {
      const mockDoc = mockDocSnapshot(
        'reg-pos',
        firestoreRegData({ source: 'pos' })
      );
      const mockGet = vi.fn().mockResolvedValue(mockDoc);
      const mockDocFn = vi.fn().mockReturnValue({ get: mockGet });
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocFn });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const result = await RegistrationRepository.findById('reg-pos');

      expect(result!.source).toBe('pos');
    });

    it('leaves optional date fields undefined when not set', async () => {
      const mockDoc = mockDocSnapshot(
        'reg-1',
        firestoreRegData({
          confirmationSentAt: undefined,
          reminderSentAt: undefined,
        })
      );
      const mockGet = vi.fn().mockResolvedValue(mockDoc);
      const mockDocFn = vi.fn().mockReturnValue({ get: mockGet });
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocFn });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const result = await RegistrationRepository.findById('reg-1');

      expect(result!.confirmationSentAt).toBeUndefined();
      expect(result!.reminderSentAt).toBeUndefined();
    });
  });

  // ── findByClassId ────────────────────────────────────────────────────

  describe('findByClassId', () => {
    it('delegates to findAll with classId filter', async () => {
      const mockGet = vi.fn().mockResolvedValue({
        docs: [mockDocSnapshot('reg-1', firestoreRegData())],
      });
      const mockOrderBy = vi.fn().mockReturnValue({ get: mockGet });
      const mockWhere = vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ orderBy: mockOrderBy }),
        orderBy: mockOrderBy,
      });
      const mockCollection = vi.fn().mockReturnValue({
        where: mockWhere,
        orderBy: mockOrderBy,
      });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const results = await RegistrationRepository.findByClassId('class-1');

      expect(results).toHaveLength(1);
      expect(mockWhere).toHaveBeenCalledWith('classId', '==', 'class-1');
    });
  });

  // ── countByClassId ───────────────────────────────────────────────────

  describe('countByClassId', () => {
    function setupMockDocs(
      docs: Array<{ quantity?: number; status: string }>
    ): void {
      const mockDocs = docs.map((d, i) => ({
        id: `reg-${i}`,
        data: () => d,
      }));

      const mockGet = vi.fn().mockResolvedValue({ docs: mockDocs });
      const mockWhere = vi.fn().mockReturnThis();
      const mockCollection = vi.fn().mockReturnValue({
        where: mockWhere,
        get: mockGet,
      });
      // Chain where calls: collection().where().where().get()
      mockWhere.mockReturnValue({ where: mockWhere, get: mockGet });

      vi.mocked(db.collection).mockImplementation(mockCollection);
    }

    it('returns 0 when no registrations exist', async () => {
      setupMockDocs([]);

      const count = await RegistrationRepository.countByClassId('class-1');
      expect(count).toBe(0);
    });

    it('sums quantities for registrations with quantity 1', async () => {
      setupMockDocs([
        { quantity: 1, status: 'confirmed' },
        { quantity: 1, status: 'confirmed' },
        { quantity: 1, status: 'confirmed' },
      ]);

      const count = await RegistrationRepository.countByClassId('class-1');
      expect(count).toBe(3);
    });

    it('sums quantities for registrations with quantity 2', async () => {
      setupMockDocs([
        { quantity: 2, status: 'confirmed' },
        { quantity: 2, status: 'confirmed' },
      ]);

      const count = await RegistrationRepository.countByClassId('class-1');
      expect(count).toBe(4);
    });

    it('sums mixed quantities correctly', async () => {
      setupMockDocs([
        { quantity: 1, status: 'confirmed' },
        { quantity: 3, status: 'pending' },
        { quantity: 2, status: 'confirmed' },
      ]);

      const count = await RegistrationRepository.countByClassId('class-1');
      expect(count).toBe(6);
    });

    it('defaults to 1 when quantity field is missing', async () => {
      setupMockDocs([
        { status: 'confirmed' },
        { quantity: 2, status: 'confirmed' },
      ]);

      const count = await RegistrationRepository.countByClassId('class-1');
      expect(count).toBe(3);
    });

    it('passes correct statuses filter to Firestore query', async () => {
      const mockGet = vi.fn().mockResolvedValue({ docs: [] });
      const mockWhere = vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ get: mockGet }),
      });
      const mockCollection = vi.fn().mockReturnValue({ where: mockWhere });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      await RegistrationRepository.countByClassId('class-1');

      expect(mockWhere).toHaveBeenCalledWith('classId', '==', 'class-1');
    });

    it('uses default statuses of pending and confirmed', async () => {
      const mockGet = vi.fn().mockResolvedValue({ docs: [] });
      const mockWhereStatus = vi
        .fn()
        .mockReturnValue({ get: mockGet });
      const mockWhere = vi
        .fn()
        .mockReturnValue({ where: mockWhereStatus });
      const mockCollection = vi.fn().mockReturnValue({ where: mockWhere });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      await RegistrationRepository.countByClassId('class-1');

      expect(mockWhereStatus).toHaveBeenCalledWith('status', 'in', [
        'pending',
        'confirmed',
      ]);
    });

    it('accepts custom statuses', async () => {
      const mockGet = vi.fn().mockResolvedValue({ docs: [] });
      const mockWhereStatus = vi
        .fn()
        .mockReturnValue({ get: mockGet });
      const mockWhere = vi
        .fn()
        .mockReturnValue({ where: mockWhereStatus });
      const mockCollection = vi.fn().mockReturnValue({ where: mockWhere });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      await RegistrationRepository.countByClassId('class-1', ['confirmed']);

      expect(mockWhereStatus).toHaveBeenCalledWith('status', 'in', [
        'confirmed',
      ]);
    });
  });

  // ── create ───────────────────────────────────────────────────────────

  describe('create', () => {
    it('creates a registration document and returns it with id and timestamps', async () => {
      let savedData: Record<string, unknown> = {};
      const mockSet = vi.fn().mockImplementation((data) => {
        savedData = data;
        return Promise.resolve();
      });

      const mockDocRef = vi.fn().mockReturnValue({
        id: 'reg-new',
        set: mockSet,
      });
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocRef });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const input = {
        classId: 'class-1',
        customerEmail: 'alice@example.com',
        customerName: 'Alice',
        quantity: 2,
        pricePaidCents: 10600,
        subtotalCents: 10000,
        taxAmountCents: 600,
        taxRatePercent: 6,
        status: 'confirmed' as const,
        source: 'web' as const,
      };

      const result = await RegistrationRepository.create(input);

      expect(mockSet).toHaveBeenCalled();
      expect(result.id).toBe('reg-new');
      expect(result.classId).toBe('class-1');
      expect(result.customerEmail).toBe('alice@example.com');
      expect(result.quantity).toBe(2);
      expect(result.createdAt).toBeInstanceOf(Date);
      expect(result.updatedAt).toBeInstanceOf(Date);
    });

    it('sets createdAt and updatedAt to the same timestamp', async () => {
      const mockSet = vi.fn().mockResolvedValue(undefined);
      const mockDocRef = vi.fn().mockReturnValue({
        id: 'reg-new',
        set: mockSet,
      });
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocRef });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const result = await RegistrationRepository.create({
        classId: 'class-1',
        customerEmail: 'bob@example.com',
        customerName: 'Bob',
        quantity: 1,
        pricePaidCents: 5300,
        subtotalCents: 5000,
        taxAmountCents: 300,
        taxRatePercent: 6,
        status: 'pending' as const,
        source: 'web' as const,
      });

      expect(result.createdAt.getTime()).toBe(result.updatedAt.getTime());
    });

    it('spreads the input data into the stored document', async () => {
      let savedData: Record<string, unknown> = {};
      const mockSet = vi.fn().mockImplementation((data) => {
        savedData = data;
        return Promise.resolve();
      });
      const mockDocRef = vi.fn().mockReturnValue({
        id: 'reg-new',
        set: mockSet,
      });
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocRef });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      await RegistrationRepository.create({
        classId: 'class-5',
        customerEmail: 'charlie@example.com',
        customerName: 'Charlie',
        customerPhone: '555-9999',
        quantity: 3,
        pricePaidCents: 15900,
        subtotalCents: 15000,
        taxAmountCents: 900,
        taxRatePercent: 6,
        squarePaymentId: 'sq-pay-5',
        status: 'confirmed' as const,
        source: 'pos' as const,
        notes: 'Window seat please',
      });

      expect(savedData.classId).toBe('class-5');
      expect(savedData.customerPhone).toBe('555-9999');
      expect(savedData.squarePaymentId).toBe('sq-pay-5');
      expect(savedData.notes).toBe('Window seat please');
    });
  });

  // ── update ───────────────────────────────────────────────────────────

  describe('update', () => {
    it('updates the document and returns the refreshed registration', async () => {
      let updatedFields: Record<string, unknown> = {};
      const mockUpdate = vi.fn().mockImplementation((data) => {
        updatedFields = data;
        return Promise.resolve();
      });
      const updatedDoc = mockDocSnapshot(
        'reg-1',
        firestoreRegData({ status: 'cancelled' })
      );
      const mockGet = vi.fn().mockResolvedValue(updatedDoc);
      const mockDocFn = vi.fn().mockReturnValue({
        update: mockUpdate,
        get: mockGet,
      });
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocFn });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const result = await RegistrationRepository.update({
        id: 'reg-1',
        status: 'cancelled',
      });

      expect(mockUpdate).toHaveBeenCalled();
      expect(updatedFields.status).toBe('cancelled');
      expect(updatedFields.updatedAt).toBeInstanceOf(Date);
      expect(result.id).toBe('reg-1');
    });

    it('sets updatedAt timestamp on the update payload', async () => {
      let updatedFields: Record<string, unknown> = {};
      const mockUpdate = vi.fn().mockImplementation((data) => {
        updatedFields = data;
        return Promise.resolve();
      });
      const updatedDoc = mockDocSnapshot('reg-1', firestoreRegData());
      const mockGet = vi.fn().mockResolvedValue(updatedDoc);
      const mockDocFn = vi.fn().mockReturnValue({
        update: mockUpdate,
        get: mockGet,
      });
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocFn });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      await RegistrationRepository.update({
        id: 'reg-1',
        notes: 'Updated notes',
      });

      expect(updatedFields.updatedAt).toBeInstanceOf(Date);
      expect(updatedFields.notes).toBe('Updated notes');
      // id should not be included in the update payload
      expect(updatedFields.id).toBeUndefined();
    });

    it('throws when the document is missing after update', async () => {
      const mockUpdate = vi.fn().mockResolvedValue(undefined);
      const mockGet = vi
        .fn()
        .mockResolvedValue(mockDocSnapshot('reg-gone', null));
      const mockDocFn = vi.fn().mockReturnValue({
        update: mockUpdate,
        get: mockGet,
      });
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocFn });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      await expect(
        RegistrationRepository.update({ id: 'reg-gone', status: 'refunded' })
      ).rejects.toThrow('Registration reg-gone not found after update');
    });
  });

  // ── getDocRef ────────────────────────────────────────────────────────

  describe('getDocRef', () => {
    it('returns a doc ref for a given id', () => {
      const mockDocRefObj = { id: 'reg-1' };
      const mockDocFn = vi.fn().mockReturnValue(mockDocRefObj);
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocFn });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const ref = RegistrationRepository.getDocRef('reg-1');

      expect(ref).toBe(mockDocRefObj);
      expect(mockDocFn).toHaveBeenCalledWith('reg-1');
    });

    it('returns an auto-generated doc ref when no id is provided', () => {
      const mockAutoRef = { id: 'auto-id' };
      const mockDocFn = vi.fn().mockReturnValue(mockAutoRef);
      const mockCollection = vi.fn().mockReturnValue({ doc: mockDocFn });
      vi.mocked(db.collection).mockImplementation(mockCollection);

      const ref = RegistrationRepository.getDocRef();

      expect(ref).toBe(mockAutoRef);
      expect(mockDocFn).toHaveBeenCalledWith();
    });
  });

  // ── Square refunds (#144) ────────────────────────────────────────────

  describe('findBySquarePaymentId', () => {
    function setupQuery(docs: Array<{ id: string; data: Record<string, unknown> }>) {
      const mockGet = vi
        .fn()
        .mockResolvedValue({ docs: docs.map((d) => mockDocSnapshot(d.id, d.data)) });
      const mockLimit = vi.fn().mockReturnValue({ get: mockGet });
      const mockWhere = vi.fn().mockReturnValue({ limit: mockLimit });
      vi.mocked(db.collection).mockReturnValue({
        where: mockWhere,
      } as unknown as ReturnType<typeof db.collection>);
      return { mockWhere, mockLimit };
    }

    it('matches one registration on squarePaymentId', async () => {
      const { mockWhere, mockLimit } = setupQuery([
        { id: 'reg-1', data: firestoreRegData() },
      ]);
      const result = await RegistrationRepository.findBySquarePaymentId('sq-pay-1');
      expect(mockWhere).toHaveBeenCalledWith('squarePaymentId', '==', 'sq-pay-1');
      expect(mockLimit).toHaveBeenCalledWith(1);
      expect(result?.id).toBe('reg-1');
    });

    it('returns undefined with no match', async () => {
      setupQuery([]);
      expect(await RegistrationRepository.findBySquarePaymentId('nope')).toBeUndefined();
    });
  });

  describe('findWithRefunds', () => {
    it('reads every registration with money refunded', async () => {
      const mockGet = vi.fn().mockResolvedValue({
        docs: [
          mockDocSnapshot('reg-1', firestoreRegData({ refundedAmountCents: 2000 })),
          mockDocSnapshot('reg-gone', null),
        ],
      });
      const mockWhere = vi.fn().mockReturnValue({ get: mockGet });
      vi.mocked(db.collection).mockReturnValue({
        where: mockWhere,
      } as unknown as ReturnType<typeof db.collection>);

      const result = await RegistrationRepository.findWithRefunds();
      expect(mockWhere).toHaveBeenCalledWith('refundedAmountCents', '>', 0);
      expect(result.map((r) => r.id)).toEqual(['reg-1']);
      expect(result[0].refundedAmountCents).toBe(2000);
    });
  });

  describe('moves between classes', () => {
    it('reads the links back, on either side', () => {
      const movedAt = new Date('2026-12-20T15:00:00Z');
      const read = (overrides: Record<string, unknown>) =>
        RegistrationRepository.fromSnapshot(
          mockDocSnapshot('reg-1', firestoreRegData(overrides)) as never
        );
      expect(
        read({ movedToRegistrationId: 'reg-2', movedToClassId: 'class-2', movedAt })
      ).toMatchObject({ movedToRegistrationId: 'reg-2', movedToClassId: 'class-2', movedAt });
      expect(
        read({ movedFromRegistrationId: 'reg-0', movedFromClassId: 'class-0' })
      ).toMatchObject({ movedFromRegistrationId: 'reg-0', movedFromClassId: 'class-0' });
      expect(read({})?.movedToRegistrationId).toBeUndefined();
    });

    it('finds the ones moved away with a single-field query', async () => {
      const where = vi.fn().mockReturnValue({
        get: vi.fn().mockResolvedValue({
          docs: [mockDocSnapshot('reg-1', firestoreRegData({ movedToRegistrationId: 'reg-2' }))],
        }),
      });
      vi.mocked(db.collection).mockReturnValue({ where } as never);
      const found = await RegistrationRepository.findMovedAway();
      expect(where).toHaveBeenCalledWith('movedToRegistrationId', '>', '');
      expect(found.map((r) => r.id)).toEqual(['reg-1']);
    });
  });

  describe('note alert claim (#327)', () => {
    const at = new Date('2026-11-08T15:00:00Z');

    function stub(data: Record<string, unknown> | null) {
      const docRef = { id: 'reg-1' };
      const txUpdate = vi.fn();
      const update = vi.fn().mockResolvedValue(undefined);
      vi.mocked(db.collection).mockReturnValue({
        doc: vi.fn().mockReturnValue({ ...docRef, update }),
      } as unknown as ReturnType<typeof db.collection>);
      vi.mocked(db.runTransaction).mockImplementation((async (
        fn: (tx: unknown) => Promise<unknown>
      ) =>
        fn({
          get: vi.fn().mockResolvedValue(mockDocSnapshot('reg-1', data)),
          update: txUpdate,
        })) as unknown as typeof db.runTransaction);
      return { txUpdate, update };
    }

    it('stamps noteAlertSentAt the first time', async () => {
      const { txUpdate } = stub(firestoreRegData());
      await expect(RegistrationRepository.claimNoteAlert('reg-1', at)).resolves.toBe(true);
      expect(txUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'reg-1' }),
        { noteAlertSentAt: at }
      );
    });

    it('refuses when already stamped or gone', async () => {
      const stamped = stub(firestoreRegData({ noteAlertSentAt: at }));
      await expect(RegistrationRepository.claimNoteAlert('reg-1', at)).resolves.toBe(false);
      expect(stamped.txUpdate).not.toHaveBeenCalled();
      stub(null);
      await expect(RegistrationRepository.claimNoteAlert('reg-1', at)).resolves.toBe(false);
    });

    it('reads the stamp back', async () => {
      vi.mocked(db.collection).mockReturnValue({
        doc: vi.fn().mockReturnValue({
          get: vi.fn().mockResolvedValue(
            mockDocSnapshot('reg-1', firestoreRegData({ noteAlertSentAt: at }))
          ),
        }),
      } as unknown as ReturnType<typeof db.collection>);
      expect((await RegistrationRepository.findById('reg-1'))?.noteAlertSentAt).toEqual(at);
    });

    it('release clears only the stamp', async () => {
      const { update } = stub(firestoreRegData());
      await RegistrationRepository.releaseNoteAlert('reg-1');
      expect(update).toHaveBeenCalledWith({ noteAlertSentAt: null });
    });
  });

  describe('applySquareRefund', () => {
    const at = new Date('2026-10-15T15:00:00Z');

    function setupTransaction(data: Record<string, unknown> | null) {
      const docRef = { id: 'reg-1' };
      const txGet = vi.fn().mockResolvedValue(mockDocSnapshot('reg-1', data));
      const txUpdate = vi.fn();
      vi.mocked(db.collection).mockReturnValue({
        doc: vi.fn().mockReturnValue(docRef),
      } as unknown as ReturnType<typeof db.collection>);
      vi.mocked(db.runTransaction).mockImplementation((async (
        fn: (tx: unknown) => Promise<unknown>
      ) => fn({ get: txGet, update: txUpdate })) as unknown as typeof db.runTransaction);
      return { docRef, txGet, txUpdate };
    }

    it('marks a full refund refunded inside the transaction', async () => {
      const { docRef, txGet, txUpdate } = setupTransaction(firestoreRegData());
      const result = await RegistrationRepository.applySquareRefund('reg-1', {
        refundId: 'rf-1',
        amountCents: 5300,
        at,
      });
      expect(txGet).toHaveBeenCalledWith(docRef);
      expect(txUpdate).toHaveBeenCalledWith(
        docRef,
        expect.objectContaining({
          status: 'refunded',
          refundedAt: at,
          refundedAmountCents: 5300,
          squareRefundId: 'rf-1',
          squareRefundIds: ['rf-1'],
          lastRefundAt: at,
          updatedAt: expect.any(Date),
        })
      );
      expect(result?.outcome).toBe('full');
      expect(result?.registration.status).toBe('refunded');
    });

    it('records a partial refund without changing the status', async () => {
      const { txUpdate } = setupTransaction(firestoreRegData());
      const result = await RegistrationRepository.applySquareRefund('reg-1', {
        refundId: 'rf-1',
        amountCents: 2000,
        at,
      });
      const written = txUpdate.mock.calls[0][1];
      expect(written).not.toHaveProperty('status');
      expect(written).toMatchObject({ refundedAmountCents: 2000, squareRefundIds: ['rf-1'] });
      expect(result?.outcome).toBe('partial');
      expect(result?.registration.status).toBe('confirmed');
    });

    it('reads squareRefundIds back and writes nothing for a refund already counted', async () => {
      const { txUpdate } = setupTransaction(
        firestoreRegData({ refundedAmountCents: 2000, squareRefundIds: ['rf-1', 42] })
      );
      const result = await RegistrationRepository.applySquareRefund('reg-1', {
        refundId: 'rf-1',
        amountCents: 2000,
        at,
      });
      expect(txUpdate).not.toHaveBeenCalled();
      expect(result?.outcome).toBe('duplicate');
      expect(result?.registration.squareRefundIds).toEqual(['rf-1']);
    });

    it('returns undefined when the registration is gone', async () => {
      const { txUpdate } = setupTransaction(null);
      const result = await RegistrationRepository.applySquareRefund('reg-1', {
        refundId: 'rf-1',
        amountCents: 2000,
        at,
      });
      expect(result).toBeUndefined();
      expect(txUpdate).not.toHaveBeenCalled();
    });
  });

  it('maps lastRefundAt and treats an empty squareRefundIds as absent', async () => {
    const lastRefundAt = new Date('2026-10-15T15:00:00Z');
    vi.mocked(db.collection).mockReturnValue({
      doc: vi.fn().mockReturnValue({
        get: vi
          .fn()
          .mockResolvedValue(
            mockDocSnapshot('reg-1', firestoreRegData({ lastRefundAt, squareRefundIds: [] }))
          ),
      }),
    } as unknown as ReturnType<typeof db.collection>);
    const reg = await RegistrationRepository.findById('reg-1');
    expect(reg?.lastRefundAt).toEqual(lastRefundAt);
    expect(reg?.squareRefundIds).toBeUndefined();
  });

  // ── Ambiguous Square refunds flagged for review (#144) ───────────────

  describe('findAll* by payment / order and review queries', () => {
    function setupWhere(docs: Array<{ id: string; data: Record<string, unknown> | null }>) {
      const mockGet = vi
        .fn()
        .mockResolvedValue({ docs: docs.map((d) => mockDocSnapshot(d.id, d.data)) });
      const mockWhere = vi.fn().mockReturnValue({ get: mockGet });
      vi.mocked(db.collection).mockReturnValue({
        where: mockWhere,
      } as unknown as ReturnType<typeof db.collection>);
      return mockWhere;
    }

    it('findAllBySquarePaymentId returns every registration on the payment', async () => {
      const where = setupWhere([
        { id: 'reg-1', data: firestoreRegData({ source: 'pos' }) },
        { id: 'reg-2', data: firestoreRegData({ source: 'pos' }) },
        { id: 'gone', data: null },
      ]);
      const result = await RegistrationRepository.findAllBySquarePaymentId('sq-pay-1');
      expect(where).toHaveBeenCalledWith('squarePaymentId', '==', 'sq-pay-1');
      expect(result.map((r) => r.id)).toEqual(['reg-1', 'reg-2']);
    });

    it('findAllBySquareOrderId returns every registration on the order', async () => {
      const where = setupWhere([{ id: 'reg-1', data: firestoreRegData() }]);
      const result = await RegistrationRepository.findAllBySquareOrderId('sq-ord-1');
      expect(where).toHaveBeenCalledWith('squareOrderId', '==', 'sq-ord-1');
      expect(result).toHaveLength(1);
    });

    it('findByConfirmationNumber matches the number exactly', async () => {
      const where = setupWhere([
        { id: 'reg-1', data: firestoreRegData({ confirmationNumber: 'MS-ABC234' }) },
      ]);
      const result = await RegistrationRepository.findByConfirmationNumber('MS-ABC234');
      expect(where).toHaveBeenCalledWith('confirmationNumber', '==', 'MS-ABC234');
      expect(result).toHaveLength(1);
    });

    it('findWithCancellationRequestSince reads requests and maps the time', async () => {
      const since = new Date('2026-08-01T00:00:00Z');
      const askedAt = new Date('2026-11-20T12:00:00Z');
      const where = setupWhere([
        { id: 'reg-1', data: firestoreRegData({ cancellationRequestedAt: askedAt }) },
      ]);
      const [reg] = await RegistrationRepository.findWithCancellationRequestSince(since);
      expect(where).toHaveBeenCalledWith('cancellationRequestedAt', '>', since);
      expect(reg.cancellationRequestedAt).toEqual(askedAt);
    });

    it('findWithRefundReviewSince reads flagged registrations and maps the review', async () => {
      const since = new Date('2026-07-17T00:00:00Z');
      const flaggedAt = new Date('2026-10-15T15:00:00Z');
      const where = setupWhere([
        {
          id: 'reg-1',
          data: firestoreRegData({
            refundReviewAt: flaggedAt,
            refundReviewAmountCents: 10000,
            refundReviewId: 'rf-1',
          }),
        },
        { id: 'gone', data: null },
      ]);
      const [reg] = await RegistrationRepository.findWithRefundReviewSince(since);
      expect(where).toHaveBeenCalledWith('refundReviewAt', '>', since);
      expect(reg).toMatchObject({
        refundReviewAt: flaggedAt,
        refundReviewAmountCents: 10000,
        refundReviewId: 'rf-1',
      });
    });
  });

  describe('cancellation requests', () => {
    const at = new Date('2026-11-20T12:00:00Z');

    const setupTransaction = setupRegistrationTransaction;

    it('records a request on a confirmed registration, once', async () => {
      const { docRef, txUpdate } = setupTransaction(firestoreRegData({ status: 'confirmed' }));
      await expect(
        RegistrationRepository.markCancellationRequested('reg-1', at)
      ).resolves.toBe(true);
      expect(txUpdate).toHaveBeenCalledWith(docRef, {
        cancellationRequestedAt: at,
        updatedAt: at,
      });
    });

    it('records nothing when already asked, not confirmed, or gone', async () => {
      for (const data of [
        firestoreRegData({ status: 'confirmed', cancellationRequestedAt: at }),
        firestoreRegData({ status: 'cancelled' }),
        null,
      ]) {
        const { txUpdate } = setupTransaction(data);
        await expect(
          RegistrationRepository.markCancellationRequested('reg-1', at)
        ).resolves.toBe(false);
        expect(txUpdate).not.toHaveBeenCalled();
      }
    });
  });

  describe('customer cancellation (#130)', () => {
    const now = new Date('2026-12-01T15:00:00Z');

    function setup(
      registration: Record<string, unknown> | null,
      heldUntil?: Date
    ) {
      const lockRef = { id: 'cancellation', delete: vi.fn() };
      const docRef = {
        id: 'reg-1',
        collection: vi.fn(() => ({ doc: vi.fn(() => lockRef) })),
      };
      const tx = {
        get: vi.fn(async (ref: unknown) =>
          ref === lockRef
            ? { data: () => (heldUntil ? { heldUntil } : undefined) }
            : mockDocSnapshot('reg-1', registration)
        ),
        set: vi.fn(),
        update: vi.fn(),
      };
      vi.mocked(db.collection).mockReturnValue({
        doc: vi.fn().mockReturnValue(docRef),
      } as unknown as ReturnType<typeof db.collection>);
      vi.mocked(db.runTransaction).mockImplementation((async (
        fn: (t: unknown) => Promise<unknown>
      ) => fn(tx)) as unknown as typeof db.runTransaction);
      return { docRef, lockRef, tx };
    }

    it('claims a free registration for two minutes', async () => {
      const { tx, lockRef } = setup(firestoreRegData());
      const claimed = await RegistrationRepository.claimCancellation('reg-1', now);
      expect(claimed).toMatchObject({ id: 'reg-1', status: 'confirmed' });
      expect(tx.set).toHaveBeenCalledWith(lockRef, {
        heldUntil: new Date('2026-12-01T15:02:00Z'),
      });
    });

    it('is refused while held, and claims again once the hold ran out', async () => {
      const held = setup(firestoreRegData(), new Date('2026-12-01T15:00:01Z'));
      expect(
        await RegistrationRepository.claimCancellation('reg-1', now)
      ).toBeUndefined();
      expect(held.tx.set).not.toHaveBeenCalled();

      setup(firestoreRegData(), now);
      expect(
        await RegistrationRepository.claimCancellation('reg-1', now)
      ).toBeDefined();
    });

    it('cannot claim one that is gone', async () => {
      setup(null);
      expect(
        await RegistrationRepository.claimCancellation('reg-1', now)
      ).toBeUndefined();
    });

    it('a hold that cannot be released is only logged', async () => {
      const { lockRef } = setup(firestoreRegData());
      lockRef.delete.mockRejectedValue(new Error('down'));
      const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      await expect(
        RegistrationRepository.releaseCancellation('reg-1')
      ).resolves.toBeUndefined();
      expect(log).toHaveBeenCalled();
      log.mockRestore();
    });

    const card = { refundId: 'rf-card', amountCents: 3300, at: now };
    const gift = { refundId: 'rf-gc', amountCents: 2000, at: now };

    it('marks it refunded with every refund counted', async () => {
      const { tx, docRef } = setup(firestoreRegData({ pricePaidCents: 5300 }));
      const result = await RegistrationRepository.completeCustomerCancellation(
        'reg-1',
        [card, gift],
        now
      );
      expect(tx.update).toHaveBeenCalledWith(docRef, {
        status: 'refunded',
        refundedAt: now,
        refundedAmountCents: 5300,
        squareRefundId: 'rf-gc',
        squareRefundIds: ['rf-card', 'rf-gc'],
        lastRefundAt: now,
        updatedAt: now,
      });
      expect(result.status).toBe('refunded');
    });

    it('counts only what the webhook has not', async () => {
      const { tx } = setup(
        firestoreRegData({
          pricePaidCents: 5300,
          refundedAmountCents: 3300,
          squareRefundIds: ['rf-card'],
        })
      );
      await RegistrationRepository.completeCustomerCancellation('reg-1', [card, gift], now);
      expect(tx.update.mock.calls[0][1]).toMatchObject({
        status: 'refunded',
        refundedAmountCents: 5300,
        squareRefundIds: ['rf-card', 'rf-gc'],
      });
    });

    it('writes nothing when the webhook already finished it', async () => {
      const { tx } = setup(
        firestoreRegData({
          status: 'refunded',
          pricePaidCents: 3300,
          refundedAmountCents: 3300,
          squareRefundIds: ['rf-card'],
        })
      );
      const result = await RegistrationRepository.completeCustomerCancellation(
        'reg-1',
        [card],
        now
      );
      expect(result.status).toBe('refunded');
      expect(tx.update).not.toHaveBeenCalled();
    });

    it('just cancels a free one', async () => {
      const { tx, docRef } = setup(firestoreRegData({ pricePaidCents: 0 }));
      await RegistrationRepository.completeCustomerCancellation('reg-1', [], now);
      expect(tx.update).toHaveBeenCalledWith(docRef, {
        status: 'cancelled',
        updatedAt: now,
      });
    });

    it('throws when it is gone', async () => {
      setup(null);
      await expect(
        RegistrationRepository.completeCustomerCancellation('reg-1', [], now)
      ).rejects.toThrow('not found');
    });
  });

  describe('flagSquareRefundForReview', () => {
    const at = new Date('2026-10-15T15:00:00Z');

    const setupTransaction = setupRegistrationTransaction;

    it('notes the refund and leaves status and amount alone', async () => {
      const { docRef, txUpdate } = setupTransaction(firestoreRegData({ source: 'pos' }));
      const result = await RegistrationRepository.flagSquareRefundForReview('reg-1', {
        refundId: 'rf-1',
        amountCents: 10000,
        at,
      });
      expect(result).toEqual({ outcome: 'flagged' });
      const written = txUpdate.mock.calls[0][1];
      expect(txUpdate.mock.calls[0][0]).toBe(docRef);
      expect(written).toMatchObject({
        squareRefundIds: ['rf-1'],
        refundReviewAt: at,
        refundReviewAmountCents: 10000,
        refundReviewId: 'rf-1',
        lastRefundAt: at,
      });
      expect(written).not.toHaveProperty('status');
      expect(written).not.toHaveProperty('refundedAmountCents');
    });

    it('writes nothing for a refund already noted', async () => {
      const { txUpdate } = setupTransaction(firestoreRegData({ squareRefundIds: ['rf-1'] }));
      const result = await RegistrationRepository.flagSquareRefundForReview('reg-1', {
        refundId: 'rf-1',
        amountCents: 10000,
        at,
      });
      expect(result).toEqual({ outcome: 'duplicate' });
      expect(txUpdate).not.toHaveBeenCalled();
    });

    it('returns undefined when the registration is gone', async () => {
      setupTransaction(null);
      expect(
        await RegistrationRepository.flagSquareRefundForReview('reg-1', {
          refundId: 'rf-1',
          amountCents: 1,
          at,
        })
      ).toBeUndefined();
    });
  });

  describe('markRefundedInSquare', () => {
    const at = new Date('2026-10-16T12:00:00Z');

    function setupDoc(after: Record<string, unknown> | null) {
      const update = vi.fn().mockResolvedValue(undefined);
      const get = vi.fn().mockResolvedValue(mockDocSnapshot('reg-1', after));
      vi.mocked(db.collection).mockReturnValue({
        doc: vi.fn().mockReturnValue({ update, get }),
      } as unknown as ReturnType<typeof db.collection>);
      return update;
    }

    const flagged = {
      id: 'reg-1',
      classId: 'class-1',
      customerEmail: 'alice@example.com',
      customerName: 'Alice',
      quantity: 1,
      pricePaidCents: 5300,
      subtotalCents: 5000,
      taxAmountCents: 300,
      taxRatePercent: 6,
      status: 'confirmed' as const,
      source: 'pos' as const,
      refundReviewAt: new Date('2026-10-15T15:00:00Z'),
      refundReviewAmountCents: 2000,
      refundReviewId: 'rf-1',
      createdAt: new Date('2026-02-01'),
      updatedAt: new Date('2026-02-02'),
    };

    it('marks it refunded for the flagged amount and clears the review with nulls', async () => {
      const update = setupDoc(
        firestoreRegData({
          status: 'refunded',
          refundedAmountCents: 2000,
          refundReviewAt: null,
          refundReviewAmountCents: null,
          refundReviewId: null,
        })
      );
      const result = await RegistrationRepository.markRefundedInSquare(flagged, at);
      expect(update).toHaveBeenCalledWith({
        status: 'refunded',
        refundedAt: at,
        lastRefundAt: at,
        refundedAmountCents: 2000,
        squareRefundId: 'rf-1',
        refundReviewAt: null,
        refundReviewAmountCents: null,
        refundReviewId: null,
        updatedAt: at,
      });
      expect(result.refundReviewAt).toBeUndefined();
      expect(result.refundReviewAmountCents).toBeUndefined();
      expect(result.refundReviewId).toBeUndefined();
    });

    it('records the whole price with no flagged refund, and no refund id', async () => {
      const update = setupDoc(firestoreRegData({ status: 'refunded' }));
      await RegistrationRepository.markRefundedInSquare({
        ...flagged,
        refundReviewAt: undefined,
        refundReviewAmountCents: undefined,
        refundReviewId: undefined,
      });
      const written = update.mock.calls[0][0];
      expect(written.refundedAmountCents).toBe(5300);
      expect(written).not.toHaveProperty('squareRefundId');
      expect(written.refundedAt).toBeInstanceOf(Date);
    });

    it('throws if the registration vanished', async () => {
      setupDoc(null);
      await expect(RegistrationRepository.markRefundedInSquare(flagged, at)).rejects.toThrow(
        'not found after update'
      );
    });
  });
});


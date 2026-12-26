import {
  createTestUser,
  clearAuthEmulator,
  clearFirestoreEmulator,
  setFirestoreDoc,
  getFirestoreDoc,
  callFunction,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import {
  ADMIN_USER,
  NON_ADMIN_USER,
} from '@maple/firebase/integration-test-utils';
import type {
  CreateStudentRequest,
  CreateStudentResponse,
  CreateInvoiceRequest,
  CreateInvoiceResponse,
  GetInvoicesRequest,
  GetInvoicesResponse,
  UpdateInvoiceRequest,
  UpdateInvoiceResponse,
  RecordInvoicePaymentRequest,
  RecordInvoicePaymentResponse,
  ResolvePosLessonAttributionRequest,
  ResolvePosLessonAttributionResponse,
  DeleteInvoiceRequest,
  DeleteInvoiceResponse,
} from '@maple/ts/firebase/api-types';
import { createClient, invoicesApi } from '@maple/ts/firebase/api-contract';

const privatePayStudent: CreateStudentRequest = {
  name: 'Private-pay Kid',
  instrument: 'violin',
  isAdultStudent: false,
  primaryTeacherId: 'instructor-test',
  isHopeScholarship: false,
  primaryContactName: 'Parent',
  primaryContactEmail: 'parent@test.com',
  status: 'active',
};

const hopeStudent: CreateStudentRequest = {
  name: 'Hope Kid',
  instrument: 'guitar',
  isAdultStudent: false,
  primaryTeacherId: 'instructor-test',
  isHopeScholarship: true,
  primaryContactName: 'Hope Parent',
  primaryContactEmail: 'hope@test.com',
  status: 'active',
};

describe('Invoice Functions', () => {
  let adminUser: TestUser;
  let nonAdminUser: TestUser;
  let privateStudentId: string;
  let hopeStudentId: string;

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

    const privateResult = await callFunction<
      CreateStudentRequest,
      CreateStudentResponse
    >({
      functionName: 'people/createStudent',
      data: privatePayStudent,
      idToken: adminUser.idToken,
    });
    privateStudentId = privateResult.data!.student.id;

    const hopeResult = await callFunction<
      CreateStudentRequest,
      CreateStudentResponse
    >({
      functionName: 'people/createStudent',
      data: hopeStudent,
      idToken: adminUser.idToken,
    });
    hopeStudentId = hopeResult.data!.student.id;
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  const sampleInvoice = (
    studentId: string
  ): CreateInvoiceRequest => ({
    studentId,
    lineItems: [
      {
        id: 'line-1',
        description: 'April tuition',
        quantity: 4,
        unitAmountCents: 3250,
        subtotalCents: 13000,
      },
    ],
  });

  describe('Auth guard', () => {
    it('rejects unauthenticated createInvoice', async () => {
      const result = await callFunction<CreateInvoiceRequest>({
        functionName: 'invoices/createInvoice',
        data: sampleInvoice(privateStudentId),
      });
      expect(result.status).toBe(401);
    });

    it('rejects non-admin createInvoice', async () => {
      const result = await callFunction<CreateInvoiceRequest>({
        functionName: 'invoices/createInvoice',
        data: sampleInvoice(privateStudentId),
        idToken: nonAdminUser.idToken,
      });
      expect([403, 500]).toContain(result.status);
    });
  });

  describe('Hope Scholarship guard', () => {
    it('rejects createInvoice for a Hope Scholarship student', async () => {
      const result = await callFunction<CreateInvoiceRequest>({
        functionName: 'invoices/createInvoice',
        data: sampleInvoice(hopeStudentId),
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });

    it('rejects createInvoice for a non-existent student', async () => {
      const result = await callFunction<CreateInvoiceRequest>({
        functionName: 'invoices/createInvoice',
        data: sampleInvoice('nonexistent-student'),
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });
  });

  describe('CRUD lifecycle', () => {
    let invoiceId: string;

    it('creates a draft invoice with server-computed total', async () => {
      const result = await callFunction<
        CreateInvoiceRequest,
        CreateInvoiceResponse
      >({
        functionName: 'invoices/createInvoice',
        data: {
          studentId: privateStudentId,
          lineItems: [
            {
              id: 'line-1',
              description: 'April tuition',
              quantity: 4,
              unitAmountCents: 3250,
              subtotalCents: 0, // client may send stale; server recomputes
            },
          ],
          notes: 'Mailed to parent 4/20',
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.invoice.status).toBe('draft');
      expect(result.data?.invoice.totalCents).toBe(13000);
      expect(result.data?.invoice.lineItems[0].subtotalCents).toBe(13000);
      expect(result.data?.invoice.issuedAt).toBeUndefined();
      expect(result.data?.invoice.paidAt).toBeUndefined();

      invoiceId = result.data!.invoice.id;
    });

    it('gets an invoice by studentId filter', async () => {
      const result = await callFunction<
        GetInvoicesRequest,
        GetInvoicesResponse
      >({
        functionName: 'invoices/getInvoices',
        data: { studentId: privateStudentId },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data!.invoices.length).toBeGreaterThanOrEqual(1);
      expect(
        result.data!.invoices.every((i) => i.studentId === privateStudentId)
      ).toBe(true);
    });

    it('edits line items and recomputes totalCents', async () => {
      const result = await callFunction<
        UpdateInvoiceRequest,
        UpdateInvoiceResponse
      >({
        functionName: 'invoices/updateInvoice',
        data: {
          id: invoiceId,
          lineItems: [
            {
              id: 'line-1',
              description: 'April tuition',
              quantity: 4,
              unitAmountCents: 3250,
              subtotalCents: 13000,
            },
            {
              id: 'line-2',
              description: 'Makeup lesson',
              quantity: 1,
              unitAmountCents: 3250,
              subtotalCents: 3250,
            },
          ],
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data!.invoice.lineItems.length).toBe(2);
      expect(result.data!.invoice.totalCents).toBe(16250);
    });

    it('transitions draft → sent and stamps issuedAt', async () => {
      const result = await callFunction<
        UpdateInvoiceRequest,
        UpdateInvoiceResponse
      >({
        functionName: 'invoices/updateInvoice',
        data: { id: invoiceId, status: 'sent' },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data!.invoice.status).toBe('sent');
      expect(result.data!.invoice.issuedAt).toBeTruthy();
      expect(result.data!.invoice.paidAt).toBeUndefined();
    });

    it('transitions sent → paid and stamps paidAt + paymentRecord (admin-manual)', async () => {
      const result = await callFunction<
        UpdateInvoiceRequest,
        UpdateInvoiceResponse
      >({
        functionName: 'invoices/updateInvoice',
        data: { id: invoiceId, status: 'paid' },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data!.invoice.status).toBe('paid');
      expect(result.data!.invoice.paidAt).toBeTruthy();
      expect(result.data!.invoice.issuedAt).toBeTruthy();
      // Manual paid transitions are attributed to the admin (legacy #281).
      expect(result.data!.invoice.paymentRecord).toBeTruthy();
      expect(result.data!.invoice.paymentRecord?.source).toBe('admin-manual');
      expect(result.data!.invoice.paymentRecord?.squarePaymentId).toBeUndefined();
    });

    it('rejects paid → sent (invalid transition)', async () => {
      const result = await callFunction<UpdateInvoiceRequest>({
        functionName: 'invoices/updateInvoice',
        data: { id: invoiceId, status: 'sent' },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });

    it('allows paid → void (refund)', async () => {
      const result = await callFunction<
        UpdateInvoiceRequest,
        UpdateInvoiceResponse
      >({
        functionName: 'invoices/updateInvoice',
        data: { id: invoiceId, status: 'void' },
        idToken: adminUser.idToken,
      });
      expect(result.status).toBe(200);
      expect(result.data!.invoice.status).toBe('void');
    });

    it('rejects void → anything (terminal)', async () => {
      const result = await callFunction<UpdateInvoiceRequest>({
        functionName: 'invoices/updateInvoice',
        data: { id: invoiceId, status: 'draft' },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });

    it('rejects deleteInvoice once voided (must stay draft for hard delete)', async () => {
      const result = await callFunction<DeleteInvoiceRequest>({
        functionName: 'invoices/deleteInvoice',
        data: { id: invoiceId },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });
  });

  describe('Draft-only hard delete', () => {
    it('hard-deletes a draft invoice', async () => {
      const created = await callFunction<
        CreateInvoiceRequest,
        CreateInvoiceResponse
      >({
        functionName: 'invoices/createInvoice',
        data: sampleInvoice(privateStudentId),
        idToken: adminUser.idToken,
      });
      const id = created.data!.invoice.id;

      const del = await callFunction<
        DeleteInvoiceRequest,
        DeleteInvoiceResponse
      >({
        functionName: 'invoices/deleteInvoice',
        data: { id },
        idToken: adminUser.idToken,
      });
      expect(del.status).toBe(200);
      expect(del.data!.success).toBe(true);

      const get = await callFunction<GetInvoicesRequest, GetInvoicesResponse>({
        functionName: 'invoices/getInvoices',
        data: {},
        idToken: adminUser.idToken,
      });
      expect(get.data!.invoices.find((i) => i.id === id)).toBeUndefined();
    });

    it('rejects hard delete once sent', async () => {
      const created = await callFunction<
        CreateInvoiceRequest,
        CreateInvoiceResponse
      >({
        functionName: 'invoices/createInvoice',
        data: sampleInvoice(privateStudentId),
        idToken: adminUser.idToken,
      });
      const id = created.data!.invoice.id;

      await callFunction<UpdateInvoiceRequest>({
        functionName: 'invoices/updateInvoice',
        data: { id, status: 'sent' },
        idToken: adminUser.idToken,
      });

      const del = await callFunction<DeleteInvoiceRequest>({
        functionName: 'invoices/deleteInvoice',
        data: { id },
        idToken: adminUser.idToken,
      });
      expect(del.status).not.toBe(200);
    });
  });

  describe('Validation', () => {
    it('rejects an empty lineItems list', async () => {
      const result = await callFunction<Partial<CreateInvoiceRequest>>({
        functionName: 'invoices/createInvoice',
        data: {
          studentId: privateStudentId,
          lineItems: [],
        },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });

    it('rejects a line item with zero quantity', async () => {
      const result = await callFunction<Partial<CreateInvoiceRequest>>({
        functionName: 'invoices/createInvoice',
        data: {
          studentId: privateStudentId,
          lineItems: [
            {
              id: 'x',
              description: 'Test',
              quantity: 0,
              unitAmountCents: 1000,
              subtotalCents: 0,
            },
          ],
        },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });
  });

  describe('recordInvoicePayment (manual / Venmo)', () => {
    async function createSentInvoice(): Promise<string> {
      const created = await callFunction<
        CreateInvoiceRequest,
        CreateInvoiceResponse
      >({
        functionName: 'invoices/createInvoice',
        data: sampleInvoice(privateStudentId),
        idToken: adminUser.idToken,
      });
      const id = created.data!.invoice.id;
      await callFunction<UpdateInvoiceRequest>({
        functionName: 'invoices/updateInvoice',
        data: { id, status: 'sent' },
        idToken: adminUser.idToken,
      });
      return id;
    }

    it('records a Venmo payment: flips to paid, attributes venmo-manual + caller uid', async () => {
      const id = await createSentInvoice();

      const result = await callFunction<
        RecordInvoicePaymentRequest,
        RecordInvoicePaymentResponse
      >({
        functionName: 'invoices/recordInvoicePayment',
        data: { id, source: 'venmo-manual', note: '@casey-nguyen' },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data!.invoice.status).toBe('paid');
      expect(result.data!.invoice.paidAt).toBeTruthy();
      expect(result.data!.invoice.paymentRecord?.source).toBe('venmo-manual');
      expect(result.data!.invoice.paymentRecord?.note).toBe('@casey-nguyen');
      expect(result.data!.invoice.paymentRecord?.recordedByUid).toBe(
        adminUser.uid
      );
    });

    it('records a cash/check (admin-manual) payment', async () => {
      const id = await createSentInvoice();

      const result = await callFunction<
        RecordInvoicePaymentRequest,
        RecordInvoicePaymentResponse
      >({
        functionName: 'invoices/recordInvoicePayment',
        data: { id, source: 'admin-manual' },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data!.invoice.paymentRecord?.source).toBe('admin-manual');
    });

    it('is idempotent: recording again leaves the first attribution intact', async () => {
      const id = await createSentInvoice();

      await callFunction<RecordInvoicePaymentRequest>({
        functionName: 'invoices/recordInvoicePayment',
        data: { id, source: 'venmo-manual' },
        idToken: adminUser.idToken,
      });
      const second = await callFunction<
        RecordInvoicePaymentRequest,
        RecordInvoicePaymentResponse
      >({
        functionName: 'invoices/recordInvoicePayment',
        data: { id, source: 'admin-manual' },
        idToken: adminUser.idToken,
      });

      expect(second.status).toBe(200);
      // First (venmo) attribution wins; the second call is a no-op.
      expect(second.data!.invoice.paymentRecord?.source).toBe('venmo-manual');
    });

    it('rejects recording a payment on a draft invoice', async () => {
      const created = await callFunction<
        CreateInvoiceRequest,
        CreateInvoiceResponse
      >({
        functionName: 'invoices/createInvoice',
        data: sampleInvoice(privateStudentId),
        idToken: adminUser.idToken,
      });
      const result = await callFunction<RecordInvoicePaymentRequest>({
        functionName: 'invoices/recordInvoicePayment',
        data: { id: created.data!.invoice.id, source: 'venmo-manual' },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });

    it('rejects a spoofed server-only source (square-webhook)', async () => {
      const id = await createSentInvoice();
      const result = await callFunction<
        Record<string, unknown>
      >({
        functionName: 'invoices/recordInvoicePayment',
        data: { id, source: 'square-webhook' },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
    });

    it('rejects unauthenticated + non-admin callers', async () => {
      const id = await createSentInvoice();

      const unauth = await callFunction<RecordInvoicePaymentRequest>({
        functionName: 'invoices/recordInvoicePayment',
        data: { id, source: 'venmo-manual' },
      });
      expect(unauth.status).toBe(401);

      const nonAdmin = await callFunction<RecordInvoicePaymentRequest>({
        functionName: 'invoices/recordInvoicePayment',
        data: { id, source: 'venmo-manual' },
        idToken: nonAdminUser.idToken,
      });
      expect([403, 500]).toContain(nonAdmin.status);
    });
  });

  describe('the same lesson is never on two live invoices', () => {
    const bill = (
      lessonId: string,
      status: 'draft' | 'sent' = 'sent'
    ): CreateInvoiceRequest => ({
      studentId: privateStudentId,
      status,
      lineItems: [
        {
          id: 'line-1',
          description: 'Lesson',
          lessonId,
          quantity: 1,
          unitAmountCents: 4500,
          subtotalCents: 4500,
        },
      ],
    });
    const create = (data: CreateInvoiceRequest) =>
      callFunction<CreateInvoiceRequest, CreateInvoiceResponse>({
        functionName: 'invoices/createInvoice',
        data,
        idToken: adminUser.idToken,
      });
    const update = (data: UpdateInvoiceRequest) =>
      callFunction<UpdateInvoiceRequest, UpdateInvoiceResponse>({
        functionName: 'invoices/updateInvoice',
        data,
        idToken: adminUser.idToken,
      });

    it('refuses a second invoice, and allows it once the first is void', async () => {
      const first = await create(bill('lesson-twice'));
      expect(first.status).toBe(200);
      const second = await create(bill('lesson-twice'));
      expect(second.status).toBe(400);
      expect(JSON.stringify(second.error)).toMatch(/already charged or invoiced/);

      await update({ id: first.data!.invoice.id, status: 'void' });
      expect((await create(bill('lesson-twice'))).status).toBe(200);
    }, 30000);

    it('lets only one of several requests at once through', async () => {
      const results = await Promise.all(
        Array.from({ length: 4 }, () => create(bill('lesson-race')))
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 400, 400, 400]);
    }, 30000);

    it('refuses to add a billed lesson to another invoice', async () => {
      await create(bill('lesson-taken'));
      const draft = await create(bill('lesson-free', 'draft'));
      const edited = await update({
        id: draft.data!.invoice.id,
        lineItems: bill('lesson-taken').lineItems,
      });
      expect(edited.status).toBe(400);
      expect((await update({ id: draft.data!.invoice.id, status: 'sent' })).status).toBe(200);
    }, 30000);
  });

  describe('createInvoice already paid (cash, check, Venmo)', () => {
    const paidFor = (lessonId: string): CreateInvoiceRequest => ({
      studentId: privateStudentId,
      status: 'paid',
      paidWith: 'venmo-manual',
      notes: 'Paid at the lesson',
      lineItems: [
        {
          id: 'line-1',
          description: 'Lesson',
          lessonId,
          quantity: 1,
          unitAmountCents: 4500,
          subtotalCents: 4500,
        },
      ],
    });

    it('records the lessons paid, attributed to how and by whom, without Square', async () => {
      const result = await callFunction<
        CreateInvoiceRequest,
        CreateInvoiceResponse
      >({
        functionName: 'invoices/createInvoice',
        data: paidFor('lesson-paid-venmo'),
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      const invoice = result.data!.invoice;
      expect(invoice.status).toBe('paid');
      expect(invoice.paidAt).toBeTruthy();
      expect(invoice.totalCents).toBe(4500);
      expect(invoice.paymentRecord?.source).toBe('venmo-manual');
      expect(invoice.paymentRecord?.recordedByUid).toBe(adminUser.uid);

      // Created paid, it never goes to Square: no Square invoice, so nobody is
      // emailed a bill they have already settled.
      await new Promise((r) => setTimeout(r, 2000));
      const listed = await callFunction<GetInvoicesRequest, GetInvoicesResponse>({
        functionName: 'invoices/getInvoices',
        data: { studentId: privateStudentId },
        idToken: adminUser.idToken,
      });
      const stored = listed.data!.invoices.find((i) => i.id === invoice.id);
      expect(stored?.status).toBe('paid');
      expect(stored?.squareInvoiceId).toBeUndefined();
    }, 30000);

    it('refuses to record a lesson that is already paid for', async () => {
      const first = await callFunction<CreateInvoiceRequest, CreateInvoiceResponse>({
        functionName: 'invoices/createInvoice',
        data: paidFor('lesson-paid-twice'),
        idToken: adminUser.idToken,
      });
      expect(first.status).toBe(200);

      const second = await callFunction<CreateInvoiceRequest, CreateInvoiceResponse>({
        functionName: 'invoices/createInvoice',
        data: paidFor('lesson-paid-twice'),
        idToken: adminUser.idToken,
      });
      expect(second.status).not.toBe(200);
      expect(JSON.stringify(second.error ?? '')).toMatch(
        /already charged or invoiced/
      );
    }, 30000);
  });

  describe('resolvePosLessonAttribution (POS lesson review)', () => {
    async function seedPending(
      id: string,
      subtotalCents: number
    ): Promise<void> {
      await setFirestoreDoc('posLessonAttributions', id, {
        squarePaymentId: id.split('__')[0],
        squareOrderId: `ORDER-${id}`,
        catalogObjectId: 'VAR_LESSON',
        itemName: 'Guitar Lesson',
        quantity: 1,
        subtotalCents,
        amountPaidCents: subtotalCents,
        occurredAt: new Date(),
        status: 'pending',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    async function getStudentInvoices(studentId: string) {
      const res = await callFunction<
        GetInvoicesRequest,
        GetInvoicesResponse
      >({
        functionName: 'invoices/getInvoices',
        data: { studentId },
        idToken: adminUser.idToken,
      });
      return res.data!.invoices;
    }

    it('attribute settles a matching open invoice as square-pos', async () => {
      // Unique amount so exactly one open invoice matches — the shared student
      // carries leftover $130 sent invoices from earlier tests, which would
      // (correctly) read as ambiguous and create a new invoice instead.
      const UNIQUE_CENTS = 7351;
      const created = await callFunction<
        CreateInvoiceRequest,
        CreateInvoiceResponse
      >({
        functionName: 'invoices/createInvoice',
        data: {
          studentId: privateStudentId,
          lineItems: [
            {
              id: 'l1',
              description: 'One-off lesson',
              quantity: 1,
              unitAmountCents: UNIQUE_CENTS,
              subtotalCents: UNIQUE_CENTS,
            },
          ],
        },
        idToken: adminUser.idToken,
      });
      const invId = created.data!.invoice.id;
      await callFunction<UpdateInvoiceRequest>({
        functionName: 'invoices/updateInvoice',
        data: { id: invId, status: 'sent' },
        idToken: adminUser.idToken,
      });
      await seedPending('PAYA__VAR_LESSON', UNIQUE_CENTS);

      const res = await callFunction<
        ResolvePosLessonAttributionRequest,
        ResolvePosLessonAttributionResponse
      >({
        functionName: 'lessons/resolvePosLessonAttribution',
        data: {
          attributionId: 'PAYA__VAR_LESSON',
          action: 'attribute',
          studentId: privateStudentId,
        },
        idToken: adminUser.idToken,
      });

      expect(res.status).toBe(200);
      expect(res.data!.attribution.status).toBe('attributed');
      expect(res.data!.attribution.invoiceId).toBe(invId);

      const settled = (await getStudentInvoices(privateStudentId)).find(
        (i) => i.id === invId
      );
      expect(settled?.status).toBe('paid');
      expect(settled?.paymentRecord?.source).toBe('square-pos');
    });

    it('attribute creates a paid invoice when none matches the amount', async () => {
      await seedPending('PAYB__VAR_LESSON', 5500);

      const res = await callFunction<
        ResolvePosLessonAttributionRequest,
        ResolvePosLessonAttributionResponse
      >({
        functionName: 'lessons/resolvePosLessonAttribution',
        data: {
          attributionId: 'PAYB__VAR_LESSON',
          action: 'attribute',
          studentId: privateStudentId,
        },
        idToken: adminUser.idToken,
      });

      expect(res.status).toBe(200);
      const newInvId = res.data!.attribution.invoiceId!;
      const created = (await getStudentInvoices(privateStudentId)).find(
        (i) => i.id === newInvId
      );
      expect(created?.status).toBe('paid');
      expect(created?.totalCents).toBe(5500);
      expect(created?.paymentRecord?.source).toBe('square-pos');
    });

    it('dismiss marks the attribution dismissed', async () => {
      await seedPending('PAYC__VAR_LESSON', 4000);
      const res = await callFunction<
        ResolvePosLessonAttributionRequest,
        ResolvePosLessonAttributionResponse
      >({
        functionName: 'lessons/resolvePosLessonAttribution',
        data: {
          attributionId: 'PAYC__VAR_LESSON',
          action: 'dismiss',
          notes: 'refunded',
        },
        idToken: adminUser.idToken,
      });
      expect(res.status).toBe(200);
      expect(res.data!.attribution.status).toBe('dismissed');
    });

    it('rejects re-resolving an already-resolved attribution', async () => {
      const res = await callFunction<ResolvePosLessonAttributionRequest>({
        functionName: 'lessons/resolvePosLessonAttribution',
        data: { attributionId: 'PAYC__VAR_LESSON', action: 'dismiss' },
        idToken: adminUser.idToken,
      });
      expect(res.status).not.toBe(200);
    });

    it('rejects unauthenticated + non-admin callers', async () => {
      await seedPending('PAYD__VAR_LESSON', 4000);
      const unauth = await callFunction<ResolvePosLessonAttributionRequest>({
        functionName: 'lessons/resolvePosLessonAttribution',
        data: { attributionId: 'PAYD__VAR_LESSON', action: 'dismiss' },
      });
      expect(unauth.status).toBe(401);

      const nonAdmin = await callFunction<ResolvePosLessonAttributionRequest>({
        functionName: 'lessons/resolvePosLessonAttribution',
        data: { attributionId: 'PAYD__VAR_LESSON', action: 'dismiss' },
        idToken: nonAdminUser.idToken,
      });
      expect([403, 500]).toContain(nonAdmin.status);
    });
  });

  describe('getInvoices status filter', () => {
    it('filters by status', async () => {
      const result = await callFunction<
        GetInvoicesRequest,
        GetInvoicesResponse
      >({
        functionName: 'invoices/getInvoices',
        data: { status: 'void' },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(
        result.data!.invoices.every((i) => i.status === 'void')
      ).toBe(true);
    });
  });

  // The rest of this file calls the way a page without the contract does. This
  // is the way the portal does (ADR-041).
  describe('With the typed contract', () => {
    it('takes one payment for an invoice, with dates as dates', async () => {
      const api = createClient(invoicesApi, async (router, route, data) => {
        const result = await callFunction<unknown, unknown>({
          functionName: `${router}/${route}`,
          data,
          idToken: adminUser.idToken,
        });
        if (result.status !== 200) throw new Error(JSON.stringify(result.error));
        return result.data;
      });
      const { invoice } = await api.createInvoice(sampleInvoice(privateStudentId));
      expect(invoice.createdAt).toBeInstanceOf(Date);
      const sent = await api.updateInvoice({ id: invoice.id, status: 'sent' });
      expect(sent.invoice.issuedAt).toBeInstanceOf(Date);

      const paid = await api.recordInvoicePayment({ id: invoice.id, source: 'admin-manual' });
      expect(paid.invoice.status).toBe('paid');
      expect(paid.invoice.paymentRecord?.recordedAt).toBeInstanceOf(Date);
      // A second tap keeps the first payment as it was recorded.
      const again = await api.recordInvoicePayment({ id: invoice.id, source: 'venmo-manual' });
      expect(again.invoice.paymentRecord).toEqual(paid.invoice.paymentRecord);

      await expect(api.deleteInvoice({ id: invoice.id })).rejects.toThrow('cannot be deleted');
      expect(await getFirestoreDoc('invoices', invoice.id)).not.toHaveProperty('__meta');
    });
  });
});

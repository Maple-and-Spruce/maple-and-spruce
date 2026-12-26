import {
  createTestUser,
  clearAuthEmulator,
  clearFirestoreEmulator,
  setFirestoreDoc,
  callFunction,
} from '@maple/firebase/integration-test-utils';
import type { TestUser } from '@maple/firebase/integration-test-utils';
import { ADMIN_USER, NON_ADMIN_USER } from '@maple/firebase/integration-test-utils';
import type {
  CreateClassRequest,
  CreateClassResponse,
  GetClassesRequest,
  GetClassesResponse,
  GetClassRequest,
  GetClassResponse,
  UpdateClassRequest,
  UpdateClassResponse,
  DeleteClassRequest,
  DeleteClassResponse,
  GetPublicClassRequest,
  GetPublicClassResponse,
  CreateInstructorRequest,
  CreateInstructorResponse,
} from '@maple/ts/firebase/api-types';

/** A future date, 30 days from now */
function futureDate(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 30);
  return d;
}

const SAMPLE_CLASS: CreateClassRequest = {
  name: 'Intro to Pottery',
  description: 'Learn the basics of wheel throwing in this hands-on workshop.',
  sessions: [{ dateTime: futureDate() }],
  durationMinutes: 120,
  capacity: 10,
  priceCents: 4500,
  skillLevel: 'beginner',
  status: 'draft',
};

describe('Class Functions', () => {
  let adminUser: TestUser;
  let nonAdminUser: TestUser;
  let instructorId: string;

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

    // Create an instructor for published class tests
    const instructorResult = await callFunction<
      CreateInstructorRequest,
      CreateInstructorResponse
    >({
      functionName: 'instructors/createInstructor',
      data: {
        name: 'Test Instructor',
        email: 'instructor@test.com',
        status: 'active',
        bio: 'Test instructor for class integration tests.',
        specialties: ['pottery'],
        payRateType: 'flat',
        payRate: 5000,
      },
      idToken: adminUser.idToken,
    });
    instructorId = instructorResult.data!.instructor.id;
  });

  afterAll(async () => {
    await clearAuthEmulator();
    await clearFirestoreEmulator();
  });

  describe('Auth guard', () => {
    it('should reject unauthenticated requests', async () => {
      const result = await callFunction<CreateClassRequest>({
        functionName: 'classes/createClass',
        data: SAMPLE_CLASS,
      });
      expect(result.status).toBe(401);
    });

    it('should reject non-admin users', async () => {
      const result = await callFunction<CreateClassRequest>({
        functionName: 'classes/createClass',
        data: SAMPLE_CLASS,
        idToken: nonAdminUser.idToken,
      });
      expect([403, 500]).toContain(result.status);
    });
  });

  describe('CRUD lifecycle', () => {
    let classId: string;

    it('should create a class', async () => {
      const result = await callFunction<
        CreateClassRequest,
        CreateClassResponse
      >({
        functionName: 'classes/createClass',
        data: SAMPLE_CLASS,
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.class).toBeDefined();
      expect(result.data?.class.name).toBe(SAMPLE_CLASS.name);
      expect(result.data?.class.description).toBe(SAMPLE_CLASS.description);
      expect(result.data?.class.durationMinutes).toBe(
        SAMPLE_CLASS.durationMinutes
      );
      expect(result.data?.class.capacity).toBe(SAMPLE_CLASS.capacity);
      expect(result.data?.class.priceCents).toBe(SAMPLE_CLASS.priceCents);
      expect(result.data?.class.skillLevel).toBe(SAMPLE_CLASS.skillLevel);
      expect(result.data?.class.status).toBe(SAMPLE_CLASS.status);
      expect(result.data?.class.id).toBeDefined();

      classId = result.data!.class.id;
    });

    it('should get all classes', async () => {
      const result = await callFunction<GetClassesRequest, GetClassesResponse>({
        functionName: 'classes/getClasses',
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.classes).toBeDefined();
      expect(result.data?.classes.length).toBeGreaterThanOrEqual(1);
    });

    it('should get class by id', async () => {
      const result = await callFunction<GetClassRequest, GetClassResponse>({
        functionName: 'classes/getClass',
        data: { id: classId },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.class.id).toBe(classId);
      expect(result.data?.class.name).toBe(SAMPLE_CLASS.name);
    });

    it('should update a class', async () => {
      const result = await callFunction<
        UpdateClassRequest,
        UpdateClassResponse
      >({
        functionName: 'classes/updateClass',
        data: {
          id: classId,
          name: 'Updated Pottery Workshop',
          capacity: 15,
          priceCents: 5500,
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.class.name).toBe('Updated Pottery Workshop');
      expect(result.data?.class.capacity).toBe(15);
      expect(result.data?.class.priceCents).toBe(5500);
      // Unchanged fields should persist
      expect(result.data?.class.description).toBe(SAMPLE_CLASS.description);
      expect(result.data?.class.skillLevel).toBe(SAMPLE_CLASS.skillLevel);
    });

    it('should publish and be readable via getPublicClass', async () => {
      // Publish the class
      const publishResult = await callFunction<
        UpdateClassRequest,
        UpdateClassResponse
      >({
        functionName: 'classes/updateClass',
        data: { id: classId, status: 'published', instructorId },
        idToken: adminUser.idToken,
      });
      expect(publishResult.status).toBe(200);
      expect(publishResult.data?.class.status).toBe('published');

      // Fetch the published class via the public endpoint (no auth required)
      const result = await callFunction<
        GetPublicClassRequest,
        GetPublicClassResponse
      >({
        functionName: 'publicSite/getPublicClass',
        data: { id: classId },
      });

      expect(result.status).toBe(200);
      expect(result.data?.class.id).toBe(classId);
      expect(result.data?.class.name).toBe('Updated Pottery Workshop');
      expect(result.data?.class.spotsRemaining).toBe(15);
    });

    it('should delete a class', async () => {
      const result = await callFunction<
        DeleteClassRequest,
        DeleteClassResponse
      >({
        functionName: 'classes/deleteClass',
        data: { id: classId },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.success).toBe(true);
    });

    it('should return not-found for deleted class', async () => {
      const result = await callFunction<GetClassRequest>({
        functionName: 'classes/getClass',
        data: { id: classId },
        idToken: adminUser.idToken,
      });

      expect(result.status).not.toBe(200);
    });
  });

  describe('Filtering', () => {
    let draftClassId: string;
    let publishedClassId: string;

    beforeAll(async () => {
      const draftResult = await callFunction<
        CreateClassRequest,
        CreateClassResponse
      >({
        functionName: 'classes/createClass',
        data: {
          ...SAMPLE_CLASS,
          name: 'Draft Weaving Class',
          status: 'draft',
        },
        idToken: adminUser.idToken,
      });
      draftClassId = draftResult.data!.class.id;

      const publishedResult = await callFunction<
        CreateClassRequest,
        CreateClassResponse
      >({
        functionName: 'classes/createClass',
        data: {
          ...SAMPLE_CLASS,
          name: 'Published Knitting Class',
          status: 'published',
          instructorId,
        },
        idToken: adminUser.idToken,
      });
      publishedClassId = publishedResult.data!.class.id;
    });

    afterAll(async () => {
      await callFunction<DeleteClassRequest>({
        functionName: 'classes/deleteClass',
        data: { id: draftClassId },
        idToken: adminUser.idToken,
      });
      await callFunction<DeleteClassRequest>({
        functionName: 'classes/deleteClass',
        data: { id: publishedClassId },
        idToken: adminUser.idToken,
      });
    });

    it('should filter classes by status', async () => {
      const result = await callFunction<GetClassesRequest, GetClassesResponse>({
        functionName: 'classes/getClasses',
        data: { status: 'draft' },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      const names = result.data?.classes.map((c) => c.name) ?? [];
      expect(names).toContain('Draft Weaving Class');
      expect(names).not.toContain('Published Knitting Class');
    });
  });

  describe('Validation', () => {
    it('should reject class with missing name', async () => {
      const result = await callFunction<Partial<CreateClassRequest>>({
        functionName: 'classes/createClass',
        data: {
          description:
            'A class with no name but a long enough description for validation.',
          sessions: [{ dateTime: futureDate() }],
          durationMinutes: 120,
          capacity: 10,
          priceCents: 4500,
          skillLevel: 'beginner',
          status: 'draft',
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).not.toBe(200);
    });

    it('should reject class with short description', async () => {
      const result = await callFunction<Partial<CreateClassRequest>>({
        functionName: 'classes/createClass',
        data: {
          name: 'Short Desc Class',
          description: 'Too short',
          sessions: [{ dateTime: futureDate() }],
          durationMinutes: 120,
          capacity: 10,
          priceCents: 4500,
          skillLevel: 'beginner',
          status: 'draft',
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).not.toBe(200);
    });

    it('should reject class with invalid duration', async () => {
      const result = await callFunction<Partial<CreateClassRequest>>({
        functionName: 'classes/createClass',
        data: {
          ...SAMPLE_CLASS,
          name: 'Bad Duration Class',
          durationMinutes: 10, // below 30 min minimum
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).not.toBe(200);
    });

    it('should reject class with capacity over 50', async () => {
      const result = await callFunction<Partial<CreateClassRequest>>({
        functionName: 'classes/createClass',
        data: {
          ...SAMPLE_CLASS,
          name: 'Too Big Class',
          capacity: 100,
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).not.toBe(200);
    });
  });

  describe('Minimum enrollment', () => {
    it('stores, reads back and clears the minimum, and keeps it off the public class', async () => {
      const created = await callFunction<CreateClassRequest, CreateClassResponse>({
        functionName: 'classes/createClass',
        data: {
          ...SAMPLE_CLASS,
          name: 'Minimum Enrollment Class',
          status: 'published',
          instructorId,
          minimumEnrollment: 4,
        },
        idToken: adminUser.idToken,
      });
      expect(created.status).toBe(200);
      const id = created.data!.class.id;

      // Read side goes through the repository mapper.
      const fetched = await callFunction<GetClassRequest, GetClassResponse>({
        functionName: 'classes/getClass',
        data: { id },
        idToken: adminUser.idToken,
      });
      expect(fetched.data?.class.minimumEnrollment).toBe(4);

      // Admin-only: never on the public class.
      const publicClass = await callFunction<
        GetPublicClassRequest,
        GetPublicClassResponse
      >({ functionName: 'publicSite/getPublicClass', data: { id } });
      expect(publicClass.status).toBe(200);
      expect(publicClass.data?.class).not.toHaveProperty('minimumEnrollment');

      const changed = await callFunction<UpdateClassRequest, UpdateClassResponse>({
        functionName: 'classes/updateClass',
        data: { id, minimumEnrollment: 6 },
        idToken: adminUser.idToken,
      });
      expect(changed.data?.class.minimumEnrollment).toBe(6);

      // Clearing sends null, which must remove it rather than be ignored.
      const cleared = await callFunction<UpdateClassRequest, UpdateClassResponse>({
        functionName: 'classes/updateClass',
        data: { id, minimumEnrollment: null },
        idToken: adminUser.idToken,
      });
      expect(cleared.status).toBe(200);
      expect(cleared.data?.class.minimumEnrollment).toBeUndefined();
    });

    it('rejects a minimum above capacity on create and update', async () => {
      const tooHigh = await callFunction<Partial<CreateClassRequest>>({
        functionName: 'classes/createClass',
        data: { ...SAMPLE_CLASS, name: 'Unreachable Minimum', minimumEnrollment: 11 },
        idToken: adminUser.idToken,
      });
      expect(tooHigh.status).not.toBe(200);

      const created = await callFunction<CreateClassRequest, CreateClassResponse>({
        functionName: 'classes/createClass',
        data: { ...SAMPLE_CLASS, name: 'Capacity Ten Class' },
        idToken: adminUser.idToken,
      });
      const id = created.data!.class.id;
      const update = await callFunction<UpdateClassRequest, UpdateClassResponse>({
        functionName: 'classes/updateClass',
        data: { id, minimumEnrollment: 11 },
        idToken: adminUser.idToken,
      });
      expect(update.status).not.toBe(200);
    });
  });

  describe('Private hours with different start times per date', () => {
    // Two days a week apart. The first offers two hours, the second one
    // hour at a time the first day does not offer.
    const day = (offsetDays: number, hourUtc: number, minute = 0): string => {
      const d = futureDate();
      d.setUTCDate(d.getUTCDate() + offsetDays);
      d.setUTCHours(hourUtc, minute, 0, 0);
      return d.toISOString();
    };
    const day1Early = day(0, 15);
    const day1Late = day(0, 16, 30);
    const day2Only = day(7, 19);

    const PRIVATE_HOURS_CLASS: CreateClassRequest = {
      ...SAMPLE_CLASS,
      name: 'Ornament Party Per Date',
      format: 'privateHours',
      durationMinutes: 60,
      capacity: 12,
      priceCents: 6000,
      sessions: [day1Early, day1Late, day2Only].map((dateTime) => ({
        dateTime: new Date(dateTime),
      })),
    };

    const startsOf = (sessions: Array<{ dateTime: Date | string }> | undefined) =>
      (sessions ?? []).map((s) => new Date(s.dateTime).toISOString()).sort();

    let id: string;

    it('stores each date with only its own hours', async () => {
      const created = await callFunction<CreateClassRequest, CreateClassResponse>({
        functionName: 'classes/createClass',
        data: PRIVATE_HOURS_CLASS,
        idToken: adminUser.idToken,
      });
      expect(created.status).toBe(200);
      id = created.data!.class.id;

      const fetched = await callFunction<GetClassRequest, GetClassResponse>({
        functionName: 'classes/getClass',
        data: { id },
        idToken: adminUser.idToken,
      });
      expect(fetched.data?.class.format).toBe('privateHours');
      expect(startsOf(fetched.data?.class.sessions)).toEqual(
        [day1Early, day1Late, day2Only].sort()
      );
    });

    it('offers exactly those hours on the public class', async () => {
      const published = await callFunction<UpdateClassRequest, UpdateClassResponse>({
        functionName: 'classes/updateClass',
        data: { id, status: 'published', instructorId },
        idToken: adminUser.idToken,
      });
      expect(published.status).toBe(200);

      const result = await callFunction<GetPublicClassRequest, GetPublicClassResponse>({
        functionName: 'publicSite/getPublicClass',
        data: { id },
      });
      expect(result.status).toBe(200);
      expect(result.data?.class.format).toBe('privateHours');
      expect(startsOf(result.data?.class.sessions)).toEqual(
        [day1Early, day1Late, day2Only].sort()
      );
      // One group per hour: three hours open.
      expect(result.data?.class.spotsRemaining).toBe(3);
    });

    it("changes one date's hours without touching the other's", async () => {
      const day2Morning = day(7, 14);
      const updated = await callFunction<UpdateClassRequest, UpdateClassResponse>({
        functionName: 'classes/updateClass',
        data: {
          id,
          sessions: [day1Early, day1Late, day2Morning, day2Only].map((dateTime) => ({
            dateTime: new Date(dateTime),
          })),
        },
        idToken: adminUser.idToken,
      });
      expect(updated.status).toBe(200);

      const fetched = await callFunction<GetClassRequest, GetClassResponse>({
        functionName: 'classes/getClass',
        data: { id },
        idToken: adminUser.idToken,
      });
      expect(startsOf(fetched.data?.class.sessions)).toEqual(
        [day1Early, day1Late, day2Morning, day2Only].sort()
      );
    });

    it('still refuses two hours that overlap on the same date', async () => {
      const result = await callFunction<Partial<CreateClassRequest>>({
        functionName: 'classes/createClass',
        data: {
          ...PRIVATE_HOURS_CLASS,
          name: 'Overlapping Per Date',
          sessions: [day1Early, day(0, 15, 30), day2Only].map((dateTime) => ({
            dateTime: new Date(dateTime),
          })),
        },
        idToken: adminUser.idToken,
      });
      expect(result.status).not.toBe(200);
      expect(JSON.stringify(result.error)).toMatch(/at least one session length apart/i);
    });
  });
});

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
  CreateCalendarEventRequest,
  CreateCalendarEventResponse,
  GetCalendarEventsRequest,
  GetCalendarEventsResponse,
  GetCalendarEventRequest,
  GetCalendarEventResponse,
  UpdateCalendarEventRequest,
  UpdateCalendarEventResponse,
  DeleteCalendarEventRequest,
  DeleteCalendarEventResponse,
} from '@maple/ts/firebase/api-types';
import { calendarApi, createClient } from '@maple/ts/firebase/api-contract';

function futureStart(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  d.setHours(10, 0, 0, 0);
  return d;
}

function futureEnd(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  d.setHours(12, 0, 0, 0);
  return d;
}

const SAMPLE_EVENT: CreateCalendarEventRequest = {
  title: 'Community Open Jam',
  description: 'Bring your instruments and join the jam session.',
  startDateTime: futureStart(),
  endDateTime: futureEnd(),
  recurrenceRule: null,
  location: '688 Beulah Road, Morgantown, WV 26508',
  type: 'jam',
  public: true,
  sourceRef: null,
  createdBy: 'test-admin-uid',
};

describe('Calendar Event Functions', () => {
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

  // The rest of this file calls the router the way a page without the contract
  // does. This is the way the portal does (ADR-041).
  describe('With the typed contract', () => {
    it('books a room and reads it back with dates as dates', async () => {
      const api = createClient(calendarApi, async (router, route, data) => {
        const result = await callFunction<unknown, unknown>({
          functionName: `${router}/${route}`,
          data,
          idToken: adminUser.idToken,
        });
        expect(result.status).toBe(200);
        return result.data;
      });
      const startDateTime = new Date('2027-03-04T15:00:00.000Z');
      const endDateTime = new Date('2027-03-04T16:00:00.000Z');
      const { calendarEvent } = await api.createCalendarEvent({
        ...SAMPLE_EVENT,
        room: 'spruce',
        startDateTime,
        endDateTime,
      });
      expect(calendarEvent).toMatchObject({ startDateTime, endDateTime });

      const { windows } = await api.getRoomSchedule({
        room: 'spruce',
        start: new Date('2027-03-04T00:00:00.000Z'),
        end: new Date('2027-03-05T00:00:00.000Z'),
      });
      expect(windows).toMatchObject([
        { eventId: calendarEvent.id, start: startDateTime, end: endDateTime },
      ]);

      await api.deleteCalendarEvent({ id: calendarEvent.id });
    });
  });

  describe('Managed rooms', () => {
    const api = createClient(calendarApi, async (router, route, data) => {
      const result = await callFunction<unknown, unknown>({
        functionName: `${router}/${route}`,
        data,
        idToken: adminUser.idToken,
      });
      if (result.status !== 200) throw new Error(JSON.stringify(result.error));
      return result.data;
    });
    const at = (hour: number) => new Date(Date.UTC(2027, 4, 6, hour));
    const book = (room: string, hour: number) =>
      api.createCalendarEvent({
        ...SAMPLE_EVENT,
        type: 'event',
        room,
        startDateTime: at(hour),
        endDateTime: at(hour + 1),
      });
    const windowsIn = async (room: string) =>
      (await api.getRoomSchedule({ room, start: at(0), end: at(23) })).windows;

    it('adds a room that is booked apart from Spruce, then retires it', async () => {
      expect((await api.getRooms({})).rooms).toMatchObject([
        { id: 'spruce', name: 'Spruce Room', active: true },
      ]);

      const { room } = await api.createRoom({ name: 'Test Loft' });
      await expect(api.createRoom({ name: 'test loft' })).rejects.toThrow(/already exists/);

      const { calendarEvent } = await book(room.id, 15);
      expect(await windowsIn(room.id)).toMatchObject([{ eventId: calendarEvent.id }]);
      expect(await windowsIn('spruce')).toEqual([]);

      // Held while something is booked in it, free to retire after.
      await expect(api.updateRoom({ id: room.id, active: false })).rejects.toThrow(
        /1 upcoming booking/
      );
      await api.deleteCalendarEvent({ id: calendarEvent.id });
      await api.updateRoom({ id: room.id, active: false });
      await expect(book(room.id, 17)).rejects.toThrow(/no longer in use/);
      expect((await api.getRooms({})).rooms).toMatchObject([
        { id: 'spruce' },
        { id: room.id, name: 'Test Loft', active: false },
      ]);
    });

    it('renames Spruce without losing it, and never retires it', async () => {
      await api.updateRoom({ id: 'spruce', name: 'Big Room' });
      expect((await api.getRooms({})).rooms[0]).toMatchObject({ id: 'spruce', name: 'Big Room' });
      await expect(api.updateRoom({ id: 'spruce', active: false })).rejects.toThrow();
      await api.updateRoom({ id: 'spruce', name: 'Spruce Room' });
    });

    it('refuses a room that does not exist', async () => {
      await expect(book('nowhere', 15)).rejects.toThrow(/does not exist/);
    });
  });

  describe('Lesson-teacher calendar scoping (#49): book rooms only', () => {
    // A pure lesson teacher may book a room but not manage arbitrary calendar
    // events (their lessons are derived). Additive on the suite's admin seed.
    let teacher: TestUser;
    let eventId: string;

    beforeAll(async () => {
      teacher = await createTestUser('cal-teacher@test.maple', 'test-password-123!');
      await setFirestoreDoc('userRoles', teacher.uid, { roles: ['lesson-teacher'] });
      const seed = await callFunction<
        CreateCalendarEventRequest,
        CreateCalendarEventResponse
      >({
        functionName: 'calendar/createCalendarEvent',
        data: SAMPLE_EVENT,
        idToken: adminUser.idToken,
      });
      eventId = seed.data!.calendarEvent.id;
    });

    it('denies creating an arbitrary (non-room) event', async () => {
      const result = await callFunction<CreateCalendarEventRequest>({
        functionName: 'calendar/createCalendarEvent',
        data: SAMPLE_EVENT, // type 'jam', no room
        idToken: teacher.idToken,
      });
      expect(result.status).toBe(403);
    });

    it('allows booking a room (event with a room set)', async () => {
      const result = await callFunction<
        CreateCalendarEventRequest,
        CreateCalendarEventResponse
      >({
        functionName: 'calendar/createCalendarEvent',
        data: {
          ...SAMPLE_EVENT,
          title: 'Spruce Room booking',
          type: 'event',
          room: 'spruce',
        },
        idToken: teacher.idToken,
      });
      expect(result.status).toBe(200);
      expect(result.data?.calendarEvent.room).toBe('spruce');
    });

    it('denies updating and deleting any event', async () => {
      const upd = await callFunction<UpdateCalendarEventRequest>({
        functionName: 'calendar/updateCalendarEvent',
        data: { id: eventId, title: 'hijacked' },
        idToken: teacher.idToken,
      });
      expect(upd.status).toBe(403);

      const del = await callFunction<DeleteCalendarEventRequest>({
        functionName: 'calendar/deleteCalendarEvent',
        data: { id: eventId },
        idToken: teacher.idToken,
      });
      expect(del.status).toBe(403);
    });
  });

  describe('Auth guard', () => {
    it('should reject unauthenticated requests', async () => {
      const result = await callFunction<CreateCalendarEventRequest>({
        functionName: 'calendar/createCalendarEvent',
        data: SAMPLE_EVENT,
      });
      expect(result.status).toBe(401);
    });

    it('should reject non-admin users', async () => {
      const result = await callFunction<CreateCalendarEventRequest>({
        functionName: 'calendar/createCalendarEvent',
        data: SAMPLE_EVENT,
        idToken: nonAdminUser.idToken,
      });
      expect([403, 500]).toContain(result.status);
    });
  });

  describe('CRUD lifecycle', () => {
    let eventId: string;

    it('should create a calendar event', async () => {
      const result = await callFunction<
        CreateCalendarEventRequest,
        CreateCalendarEventResponse
      >({
        functionName: 'calendar/createCalendarEvent',
        data: { ...SAMPLE_EVENT, createdBy: adminUser.uid },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.calendarEvent).toBeDefined();
      expect(result.data?.calendarEvent.title).toBe(SAMPLE_EVENT.title);
      expect(result.data?.calendarEvent.description).toBe(
        SAMPLE_EVENT.description
      );
      expect(result.data?.calendarEvent.type).toBe('jam');
      expect(result.data?.calendarEvent.public).toBe(true);
      expect(result.data?.calendarEvent.location).toBe(SAMPLE_EVENT.location);
      expect(result.data?.calendarEvent.id).toBeDefined();

      eventId = result.data!.calendarEvent.id;
    });

    it('should get all calendar events', async () => {
      const result = await callFunction<
        GetCalendarEventsRequest,
        GetCalendarEventsResponse
      >({
        functionName: 'calendar/getCalendarEvents',
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.calendarEvents).toBeDefined();
      expect(result.data?.calendarEvents.length).toBeGreaterThanOrEqual(1);
    });

    it('should get calendar event by id', async () => {
      const result = await callFunction<
        GetCalendarEventRequest,
        GetCalendarEventResponse
      >({
        functionName: 'calendar/getCalendarEvent',
        data: { id: eventId },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.calendarEvent.id).toBe(eventId);
      expect(result.data?.calendarEvent.title).toBe(SAMPLE_EVENT.title);
    });

    it('should update a calendar event', async () => {
      const result = await callFunction<
        UpdateCalendarEventRequest,
        UpdateCalendarEventResponse
      >({
        functionName: 'calendar/updateCalendarEvent',
        data: {
          id: eventId,
          title: 'Updated Jam Session',
          public: false,
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.calendarEvent.title).toBe('Updated Jam Session');
      expect(result.data?.calendarEvent.public).toBe(false);
      // Unchanged fields should persist
      expect(result.data?.calendarEvent.type).toBe('jam');
      expect(result.data?.calendarEvent.description).toBe(
        SAMPLE_EVENT.description
      );
    });

    it('should delete a calendar event', async () => {
      const result = await callFunction<
        DeleteCalendarEventRequest,
        DeleteCalendarEventResponse
      >({
        functionName: 'calendar/deleteCalendarEvent',
        data: { id: eventId },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      expect(result.data?.success).toBe(true);
    });

    it('should return not-found for deleted event', async () => {
      const result = await callFunction<GetCalendarEventRequest>({
        functionName: 'calendar/getCalendarEvent',
        data: { id: eventId },
        idToken: adminUser.idToken,
      });

      expect(result.status).not.toBe(200);
    });
  });

  describe('Filtering by type', () => {
    let jamEventId: string;
    let hoursEventId: string;

    beforeAll(async () => {
      const [jamRes, hoursRes] = await Promise.all([
        callFunction<CreateCalendarEventRequest, CreateCalendarEventResponse>({
          functionName: 'calendar/createCalendarEvent',
          data: {
            ...SAMPLE_EVENT,
            title: 'Filter Test Jam',
            type: 'jam',
            createdBy: adminUser.uid,
          },
          idToken: adminUser.idToken,
        }),
        callFunction<CreateCalendarEventRequest, CreateCalendarEventResponse>({
          functionName: 'calendar/createCalendarEvent',
          data: {
            ...SAMPLE_EVENT,
            title: 'Filter Test Hours',
            type: 'hours',
            createdBy: adminUser.uid,
          },
          idToken: adminUser.idToken,
        }),
      ]);

      jamEventId = jamRes.data!.calendarEvent.id;
      hoursEventId = hoursRes.data!.calendarEvent.id;
    });

    afterAll(async () => {
      await Promise.all([
        callFunction<DeleteCalendarEventRequest>({
          functionName: 'calendar/deleteCalendarEvent',
          data: { id: jamEventId },
          idToken: adminUser.idToken,
        }),
        callFunction<DeleteCalendarEventRequest>({
          functionName: 'calendar/deleteCalendarEvent',
          data: { id: hoursEventId },
          idToken: adminUser.idToken,
        }),
      ]);
    });

    it('should filter events by type', async () => {
      const result = await callFunction<
        GetCalendarEventsRequest,
        GetCalendarEventsResponse
      >({
        functionName: 'calendar/getCalendarEvents',
        data: { type: 'jam' },
        idToken: adminUser.idToken,
      });

      expect(result.status).toBe(200);
      const titles = result.data?.calendarEvents.map((e) => e.title) ?? [];
      expect(titles).toContain('Filter Test Jam');
      expect(titles).not.toContain('Filter Test Hours');
    });
  });

  describe('Validation', () => {
    it('should reject event with missing title', async () => {
      const result = await callFunction({
        functionName: 'calendar/createCalendarEvent',
        data: {
          description: 'No title event',
          startDateTime: futureStart(),
          endDateTime: futureEnd(),
          type: 'event',
          public: true,
          recurrenceRule: null,
          location: 'Test',
          sourceRef: null,
          createdBy: adminUser.uid,
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).not.toBe(200);
    });

    it('should reject event with end before start', async () => {
      const result = await callFunction({
        functionName: 'calendar/createCalendarEvent',
        data: {
          title: 'Backwards Time Event',
          description: 'End is before start',
          startDateTime: futureEnd(), // later time
          endDateTime: futureStart(), // earlier time
          type: 'event',
          public: true,
          recurrenceRule: null,
          location: 'Test',
          sourceRef: null,
          createdBy: adminUser.uid,
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).not.toBe(200);
    });

    it('should reject event with title too short', async () => {
      const result = await callFunction({
        functionName: 'calendar/createCalendarEvent',
        data: {
          title: 'Hi',
          description: 'Short title',
          startDateTime: futureStart(),
          endDateTime: futureEnd(),
          type: 'event',
          public: true,
          recurrenceRule: null,
          location: 'Test',
          sourceRef: null,
          createdBy: adminUser.uid,
        },
        idToken: adminUser.idToken,
      });

      expect(result.status).not.toBe(200);
    });
  });
});

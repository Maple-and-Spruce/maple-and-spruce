import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ regFindById: vi.fn(), classFindById: vi.fn() }));

vi.mock('@maple/firebase/database', () => ({
  RegistrationRepository: { findById: mocks.regFindById },
  ClassRepository: { findById: mocks.classFindById },
}));
vi.mock('@maple/firebase/functions', () => ({
  parseGiftSeatToken: (token: string) => {
    const [registrationId, printToken] = String(token ?? '').split('.');
    return printToken ? { registrationId, printToken } : undefined;
  },
  giftSeatTokenMatches: (a: string, b?: string) => a === b,
  throwInvalidArgument: (message: string) => {
    throw new Error(message);
  },
  throwFailedPrecondition: (message: string) => {
    throw new Error(message);
  },
}));

import {
  getGiftSeat,
  GIFT_SEAT_LINK_INVALID_MESSAGE,
  GIFT_SEAT_NOT_BOOKED_MESSAGE,
} from './get-gift-seat';

const seat = {
  id: 'reg-1',
  classId: 'class-1',
  status: 'confirmed',
  customerName: 'Robin Ashfield',
  customerEmail: 'robin@example.com',
  pricePaidCents: 6360,
  gift: {
    recipientName: 'Olive',
    recipientEmail: 'olive@example.com',
    message: 'Have fun!',
    sendTo: 'recipient',
    printToken: 'secret',
  },
};
const tryIt = {
  id: 'class-1',
  name: 'Stained Glass TryIt',
  status: 'published',
  // 1 PM Eastern, and already Sunday the 24th in some time zones.
  sessions: [{ dateTime: new Date('2027-01-23T18:00:00Z') }],
};
const later = {
  ...tryIt,
  id: 'class-2',
  sessions: [{ dateTime: new Date('2027-02-06T18:00:00Z') }],
};

let registrations: Record<string, unknown>;
beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  registrations = { 'reg-1': seat };
  mocks.regFindById.mockImplementation(async (id: string) => registrations[id]);
  mocks.classFindById.mockImplementation(
    async (id: string) => ({ 'class-1': tryIt, 'class-2': later })[id]
  );
});

const open = (token = 'reg-1.secret') => getGiftSeat({ token });

describe('getGiftSeat', () => {
  it('gives the card its words, and no email or payment', async () => {
    const result = await open();
    expect(result).toEqual({
      recipientName: 'Olive',
      fromName: 'Robin Ashfield',
      message: 'Have fun!',
      className: 'Stained Glass TryIt',
      classDate: 'Saturday, January 23',
      classTime: '1:00 PM',
      location: 'Maple & Spruce',
    });
    expect(JSON.stringify(result)).not.toMatch(/@|6360/);
  });

  it('lists the dates of a series', async () => {
    mocks.classFindById.mockResolvedValue({
      ...tryIt,
      sessions: [...tryIt.sessions, ...later.sessions],
    });
    const { classDate } = await open();
    expect(classDate.replace(/\u00a0/g, ' ')).toBe('Jan 23, Feb 6');
  });

  it('shows the new date after staff move the seat', async () => {
    registrations = {
      'reg-1': { ...seat, status: 'cancelled', movedToRegistrationId: 'reg-2' },
      'reg-2': { ...seat, id: 'reg-2', classId: 'class-2' },
    };
    expect((await open()).classDate).toBe('Saturday, February 6');
  });

  it.each([
    ['cancelled', { status: 'cancelled' }],
    ['refunded', { status: 'refunded' }],
    ['not paid yet', { status: 'pending' }],
    ['moved in a loop', { status: 'cancelled', movedToRegistrationId: 'reg-1' }],
  ])('prints nothing for a seat that is %s', async (_name, change) => {
    registrations = { 'reg-1': { ...seat, ...change } };
    await expect(open()).rejects.toThrow(GIFT_SEAT_NOT_BOOKED_MESSAGE);
  });

  it('prints nothing for a cancelled class', async () => {
    mocks.classFindById.mockResolvedValue({ ...tryIt, status: 'cancelled' });
    await expect(open()).rejects.toThrow(GIFT_SEAT_NOT_BOOKED_MESSAGE);
  });

  it('gives every bad link the same answer', async () => {
    registrations['reg-9'] = { ...seat, gift: undefined };
    for (const token of ['', 'reg-1', 'reg-1.wrong', 'nope.secret', 'reg-9.secret']) {
      await expect(open(token)).rejects.toThrow(GIFT_SEAT_LINK_INVALID_MESSAGE);
    }
    expect(mocks.classFindById).not.toHaveBeenCalled();
  });
});

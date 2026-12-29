/**
 * An invented class calendar for the advice strip, shaped like a real thin
 * winter: a full January, one class in February, none in March.
 */
import type { Class, Registration, WaitlistFollowUp } from '@maple/ts/domain';

/** Tuesday, December 29, 2026, 9 AM local. */
export const ADVICE_NOW = new Date(2026, 11, 29, 9);

export function adviceClass(
  id: string,
  name: string,
  dates: Date[],
  extra: Partial<Class> = {},
): Class {
  return {
    id,
    name,
    description: 'An invented class.',
    sessions: dates.map((dateTime) => ({ dateTime })),
    durationMinutes: 120,
    capacity: 8,
    priceCents: 6000,
    skillLevel: 'beginner',
    status: 'published',
    createdAt: new Date(2026, 11, 1),
    updatedAt: new Date(2026, 11, 1),
    ...extra,
  } as Class;
}

export function adviceSeats(classId: string, quantity: number): Registration {
  return {
    id: `reg-${classId}`,
    classId,
    customerName: 'Test Student',
    customerEmail: 'student@example.com',
    quantity,
    status: 'confirmed',
  } as Registration;
}

/** An evening class on this day of a 2027 month (0 = January). */
export const evening = (month: number, day: number): Date =>
  new Date(2027, month, day, 18);

export const adviceClasses: Class[] = [
  adviceClass('snow-7', 'Glass Snowflakes', [evening(0, 7)], { categoryId: 'glass' }),
  adviceClass('knots-8', 'Knotted Bracelets', [evening(0, 8)]),
  adviceClass('paper-10', 'Paper Party Workshop', [evening(0, 10), evening(0, 17)], {
    capacity: 5,
  }),
  adviceClass('copper-14', 'Copper Earrings', [evening(0, 14)]),
  adviceClass('glass-15', 'First Stained Glass', [evening(0, 15)]),
  adviceClass(
    'series-20',
    'Daytime Glass Series',
    [20, 27].map((d) => evening(0, d)).concat([3, 10, 17, 24].map((d) => evening(1, d))),
  ),
  adviceClass('fabric-26', 'Fabric Pictures', [evening(0, 26)]),
  adviceClass(
    'series-feb',
    'Evening Glass Series',
    [18, 25].map((d) => evening(1, d)).concat([4, 11, 18, 25].map((d) => evening(2, d))),
  ),
  adviceClass('basket-jan', 'Market Basket', [evening(0, 16)], { status: 'draft' }),
  adviceClass('journal-jan', 'Scrap Journals', [evening(0, 17)], { status: 'draft' }),
  adviceClass('basket-feb', 'Heart Basket', [evening(1, 14)], { status: 'draft' }),
  adviceClass('wheel-feb', 'Try the Wheel', [evening(1, 23)], { status: 'draft' }),
];

export const adviceRegistrations: Registration[] = [
  adviceSeats('snow-7', 8),
  adviceSeats('knots-8', 6),
  adviceSeats('paper-10', 2),
  adviceSeats('copper-14', 4),
  adviceSeats('glass-15', 8),
  adviceSeats('series-20', 2),
];

/** Two invented past waitlisters who could be told about the daytime series. */
export const adviceFollowUps: WaitlistFollowUp[] = [
  {
    categoryId: 'series',
    categoryName: 'Glass series',
    people: ['one@example.com', 'two@example.com'].map((email) => ({
      email,
      waitedFor: 'Evening Glass Series',
      joinedAt: '2026-11-20T15:00:00.000Z',
      offers: [
        {
          classId: 'series-20',
          name: 'Daytime Glass Series',
          when: 'Jan 20',
          price: '$240',
          url: 'https://example.com/classes/series',
        },
      ],
      signups: [{ classId: 'series-old', id: email }],
    })),
    openClasses: [],
    latestSignupAt: '2026-11-20T15:00:00.000Z',
    latestClassAt: '2026-12-01T15:00:00.000Z',
  },
];

/** Six ordinary classes, 60 days ahead, in every month asked for: nothing to do. */
export function fullMonths(months: number[]): Class[] {
  return months.flatMap((m) =>
    [4, 9, 12, 18, 23, 25].map((d) => adviceClass(`m${m}-${d}`, 'Knotted Bracelets', [evening(m, d)])),
  );
}

/**
 * An invented class calendar, shaped like a real thin winter: a full January,
 * one class in February. Times are the studio's, in any test timezone.
 */
import { zonedWallClockToInstant } from '@maple/ts/domain';
import type { Class, Instructor, Registration } from '@maple/ts/domain';

export const studioTime = (key: string, hour = 18): Date => {
  const [y, m, d] = key.split('-').map(Number);
  return zonedWallClockToInstant(y, m, d, hour * 60);
};

/** Tuesday, December 29, 2026, 9 AM. */
export const CALENDAR_NOW = studioTime('2026-12-29', 9);

export function calendarClass(
  id: string,
  name: string,
  dates: string[],
  extra: Partial<Class> = {}
): Class {
  return {
    id,
    name,
    description: 'An invented class.',
    instructorId: 'ins-ada',
    sessions: dates.map((d) => ({ dateTime: studioTime(d) })),
    durationMinutes: 90,
    capacity: 8,
    priceCents: 4500,
    skillLevel: 'beginner',
    status: 'published',
    createdAt: CALENDAR_NOW,
    updatedAt: CALENDAR_NOW,
    ...extra,
  };
}

/** This many single classes in a month, from the 4th. */
export const classesIn = (month: string, count: number): Class[] =>
  Array.from({ length: count }, (_, i) =>
    calendarClass(`${month}-${i}`, `Class ${i + 1}`, [
      `${month}-${String(4 + i * 3).padStart(2, '0')}`,
    ])
  );

export const thinWinter: Class[] = [
  ...classesIn('2027-01', 6),
  calendarClass('series-feb', 'Evening Glass Series', [
    '2027-02-18',
    '2027-02-25',
    '2027-03-04',
  ]),
];

const guest = { instructorId: 'ins-guest' };

/** The same winter, with drafts and earlier classes to plan February from. */
export const planningClasses: Class[] = [
  ...thinWinter,
  calendarClass('basket-feb', 'Heart Basket', ['2027-02-14'], { ...guest, status: 'draft' }),
  calendarClass('copper-1', 'Copper Earrings', ['2026-09-15']),
  calendarClass('copper-2', 'Copper Earrings', ['2026-11-10']),
  calendarClass('glass-1', 'First Stained Glass', ['2026-11-17'], { durationMinutes: 180 }),
  calendarClass('fabric-1', 'Fabric Pictures', ['2026-12-08'], guest),
  calendarClass('fabric-2', 'Fabric Pictures', ['2027-01-26'], guest),
];

export const planningRegistrations: Registration[] = (
  [
    ['copper-1', 7],
    ['copper-2', 8],
    ['glass-1', 7],
    ['fabric-1', 8],
  ] as const
).map(
  ([classId, quantity]) =>
    ({
      id: `reg-${classId}`,
      classId,
      quantity,
      customerName: 'Test Student',
      customerEmail: 'student@example.com',
      status: 'confirmed',
    }) as Registration
);

export const planningInstructors = [
  { id: 'ins-ada', name: 'Ada Teacher' },
  { id: 'ins-guest', name: 'Olive Thompson', isContractor: true },
] as Instructor[];

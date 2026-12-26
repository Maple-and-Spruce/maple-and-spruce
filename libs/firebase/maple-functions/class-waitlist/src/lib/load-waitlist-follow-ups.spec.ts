import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  signups: vi.fn(),
  classes: vi.fn(),
  categories: vi.fn(),
  optedOut: vi.fn(),
  since: vi.fn(),
  byClass: vi.fn(),
}));
vi.mock('@maple/firebase/database', () => ({
  ClassWaitlistRepository: { findAllSignups: mocks.signups },
  ClassRepository: { findAll: mocks.classes },
  ClassCategoryRepository: { findAll: mocks.categories },
  EmailOptOutRepository: { findOptedOut: mocks.optedOut },
  RegistrationRepository: { findCreatedSince: mocks.since, findByClassId: mocks.byClass },
}));

import { loadWaitlistFollowUps } from './load-waitlist-follow-ups';

const NOW = new Date('2026-12-21T15:00:00Z');
const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000);
const cls = (id: string, days: number) => ({
  id,
  name: id,
  status: 'published',
  categoryId: 'cat',
  sessions: [{ dateTime: at(days) }],
  capacity: 1,
  priceCents: 1000,
  webflowSlug: id,
  createdAt: at(-60),
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.signups.mockResolvedValue([
    { id: 'robin@example.com', classId: 'past', email: 'robin@example.com', createdAt: at(-30) },
  ]);
  mocks.classes.mockResolvedValue([cls('past', -20), cls('jan', 20)]);
  mocks.categories.mockResolvedValue([{ id: 'cat', name: 'Kinusaiga' }]);
  mocks.optedOut.mockResolvedValue(new Set());
  mocks.since.mockResolvedValue([]);
  mocks.byClass.mockResolvedValue([]);
});

describe('loadWaitlistFollowUps', () => {
  it('reads bookings since the oldest signup, and all of each open class', async () => {
    expect(await loadWaitlistFollowUps(NOW)).toHaveLength(1);
    expect(mocks.since).toHaveBeenCalledWith(at(-30));
    expect(mocks.byClass.mock.calls).toEqual([['jan']]);
  });

  it('counts a booking older than every signup against the seats', async () => {
    mocks.byClass.mockResolvedValue([
      { id: 'r', classId: 'jan', customerEmail: 'olive@example.com', status: 'confirmed', quantity: 1, createdAt: at(-59) },
    ]);
    expect(await loadWaitlistFollowUps(NOW)).toEqual([]);
  });

  it('stops early when no class is open', async () => {
    mocks.classes.mockResolvedValue([cls('past', -20)]);
    expect(await loadWaitlistFollowUps(NOW)).toEqual([]);
    expect(mocks.since).not.toHaveBeenCalled();
  });
});

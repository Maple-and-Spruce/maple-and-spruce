import { describe, it, expect, vi, beforeEach } from 'vitest';

/** An in-memory Firestore: `collection/id` → data. */
const store = vi.hoisted(() => new Map<string, Record<string, unknown>>());

vi.mock('./utilities/database.config', () => {
  const ref = (path: string) => ({
    path,
    set: async (data: Record<string, unknown>) => void store.set(path, data),
    get: async () => ({ exists: store.has(path), data: () => store.get(path) }),
  });
  return {
    getDb: () => ({
      collection: (name: string) => ({ doc: (id: string) => ref(`${name}/${id}`) }),
      getAll: (...refs: Array<ReturnType<typeof ref>>) =>
        Promise.all(refs.map((r) => r.get())),
    }),
  };
});

import { EmailOptOutRepository } from './email-opt-out.repository';

describe('EmailOptOutRepository', () => {
  beforeEach(() => store.clear());

  it('opts out only the address the link was made for', async () => {
    const token = await EmailOptOutRepository.createLinkToken(' Robin@Example.com ');
    await EmailOptOutRepository.createLinkToken('olive@example.com');

    expect(await EmailOptOutRepository.optOutByToken(token)).toBe(true);
    // Twice is fine: people click again.
    expect(await EmailOptOutRepository.optOutByToken(token)).toBe(true);

    expect(
      await EmailOptOutRepository.findOptedOut(['ROBIN@example.com', 'olive@example.com'])
    ).toEqual(new Set(['robin@example.com']));
  });

  it('never stores the token itself', async () => {
    const token = await EmailOptOutRepository.createLinkToken('robin@example.com');
    expect(JSON.stringify([...store])).not.toContain(token);
  });

  it('refuses an unknown token', async () => {
    expect(await EmailOptOutRepository.optOutByToken('nope')).toBe(false);
    expect(store.size).toBe(0);
  });

  it('asks nothing for no addresses, and copes with a slash in one', async () => {
    expect(await EmailOptOutRepository.findOptedOut([])).toEqual(new Set());
    const token = await EmailOptOutRepository.createLinkToken('a/b@example.com');
    await EmailOptOutRepository.optOutByToken(token);
    expect(store.has('emailOptOuts/a%2Fb%40example.com')).toBe(true);
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('./utilities/database.config', () => ({
  db: { collection: vi.fn() },
}));

import { ArtistRepository } from './artist.repository';
import { db } from './utilities/database.config';

function mockArtistDoc(data: Record<string, unknown>) {
  const get = vi.fn().mockResolvedValue({ exists: true, id: 'artist-1', data: () => data });
  vi.mocked(db.collection).mockReturnValue({
    doc: vi.fn().mockReturnValue({ get }),
  } as never);
}

const base = {
  name: 'Robin Ashfield',
  status: 'active',
  createdAt: { toDate: () => new Date('2026-12-01') },
  updatedAt: { toDate: () => new Date('2026-12-01') },
};

describe('ArtistRepository.findById', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reads a null split and email back as not set', async () => {
    // A callable sends an omitted field as null, so an artist added with only
    // a name is stored this way. A null split must not read as 0%.
    mockArtistDoc({ ...base, email: null, phone: null, defaultCommissionRate: null });

    const artist = await ArtistRepository.findById('artist-1');

    expect(artist?.defaultCommissionRate).toBeUndefined();
    expect(artist?.email).toBeUndefined();
    expect(artist?.phone).toBeUndefined();
  });

  it('keeps a real split, including 0', async () => {
    mockArtistDoc({ ...base, email: 'robin@example.com', defaultCommissionRate: 0 });

    const artist = await ArtistRepository.findById('artist-1');

    expect(artist?.defaultCommissionRate).toBe(0);
    expect(artist?.email).toBe('robin@example.com');
  });
});

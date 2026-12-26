import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  MusicTogetherSemesterRepository: { create: mocks.create },
}));
vi.mock('@maple/ts/validation', () => ({ musicTogetherSemesterValidation: vi.fn() }));

import { createMusicTogetherSemester } from './create-music-together-semester';

const handler = createMusicTogetherSemester as unknown as (...args: unknown[]) => Promise<unknown>;

describe('createMusicTogetherSemester', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates a semester and returns it', async () => {
    const input = { name: 'Fall 2026', season: 'fall', year: 2026 };
    mocks.create.mockResolvedValue({ id: 'sem-1', ...input });

    const result = (await handler(input)) as {
      semester: { id: string };
    };

    expect(mocks.create).toHaveBeenCalledWith(input);
    expect(result.semester.id).toBe('sem-1');
  });
});

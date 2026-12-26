import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock('@maple/firebase/database', () => ({
  MusicTogetherDemoRepository: { create: mocks.create },
}));
vi.mock('@maple/ts/validation', () => ({ musicTogetherDemoValidation: vi.fn() }));

import { createMusicTogetherDemo } from './create-music-together-demo';

const handler = createMusicTogetherDemo as unknown as (...args: unknown[]) => Promise<unknown>;

describe('createMusicTogetherDemo', () => {
  beforeEach(() => vi.clearAllMocks());

  it('creates a demo and returns it', async () => {
    const input = {
      dateTime: new Date('2030-08-03T14:00:00Z'),
      location: 'Library',
      capacityFamilies: 8,
      visible: true,
    };
    mocks.create.mockResolvedValue({ id: 'demo-1', ...input });

    const result = (await handler(input)) as {
      demo: { id: string };
    };

    expect(mocks.create).toHaveBeenCalledWith(input);
    expect(result.demo.id).toBe('demo-1');
  });
});

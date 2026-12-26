import { describe, expect, it, vi } from 'vitest';

vi.mock('@maple/firebase/database', () => ({}));
vi.mock('@maple/firebase/functions', () => {
  // Each route records what its builder chain asked for.
  const step = (declared: Record<string, unknown>) => ({
    requiringRole: (role: unknown) => step({ ...declared, role }),
    validating: (suite: unknown) => step({ ...declared, validated: suite }),
    asRoute: ({ name }: { name: string }) => ({ ...declared, handler: name }),
  });
  return {
    Functions: { endpoint: step({}), router: (_api: unknown, routes: unknown) => routes },
    Role: { Admin: 'admin', MtTeacher: 'mt-teacher' },
  };
});

import { musicTogetherApi } from '@maple/ts/firebase/api-contract';
import {
  musicTogetherDemoValidation,
  musicTogetherSectionValidation,
  musicTogetherSemesterValidation,
} from '@maple/ts/validation';
import { musicTogether } from './music-together.router';

describe('musicTogether router', () => {
  it('is for admins and the Music Together teacher, and checks what they add', () => {
    const role = ['admin', 'mt-teacher'];
    expect(musicTogether).toEqual({
      ...Object.fromEntries(
        Object.keys(musicTogetherApi.routes).map((name) => [name, { handler: name, role }])
      ),
      createMusicTogetherSemester: {
        handler: 'createMusicTogetherSemester',
        role,
        validated: musicTogetherSemesterValidation,
      },
      createMusicTogetherSection: {
        handler: 'createMusicTogetherSection',
        role,
        validated: musicTogetherSectionValidation,
      },
      createMusicTogetherDemo: {
        handler: 'createMusicTogetherDemo',
        role,
        validated: musicTogetherDemoValidation,
      },
    });
  });
});

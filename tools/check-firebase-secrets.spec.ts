import { describe, expect, it, vi } from 'vitest';
import {
  checkProject,
  codebaseSecrets,
  declaredSecrets,
  matrixCodebases,
  secretState,
} from './check-firebase-secrets';

const read = (...sources: string[]) =>
  declaredSecrets(new Map(sources.map((text, i) => [`f${i}.ts`, text])));

describe('declaredSecrets', () => {
  it.each([
    ['defineSecret', `const a = defineSecret('A');`],
    ['usingSecrets', `Functions.endpoint.usingSecrets('A').handle(fn);`],
    ['a spread constant', `const N = ['A'] as const; b.usingSecrets(...N);`],
    [
      'a mapped constant',
      `const N = ['A'] as const; const p = N.map((name) => defineSecret(name));`,
    ],
    [
      'a constant built from others',
      `const X = ['A'] as const; const N = [...X] as const; b.usingSecrets(...N);`,
    ],
  ])('reads %s', (_name, source) => {
    expect(read(source)).toEqual({ names: ['A'], unresolved: [] });
  });

  it('finds a constant declared in another file', () => {
    expect(
      read(`b.usingSecrets(...N);`, `export const N = ['B', 'A'] as const;`)
        .names,
    ).toEqual(['A', 'B']);
  });

  it('ignores comments and constants nothing uses', () => {
    expect(
      read(`// defineSecret('A')\nconst N = ['B'] as const;`).names,
    ).toEqual([]);
  });

  it('reports a name it cannot read instead of skipping it', () => {
    expect(read(`\ndefineSecret(pickName());`)).toEqual({
      names: [],
      unresolved: ['f0.ts:2'],
    });
  });

  it('will not guess between two constants with the same name', () => {
    expect(
      read(`const N = ['A']; b.usingSecrets(...N);`, `const N = ['B'];`)
        .unresolved,
    ).toHaveLength(1);
  });
});

describe('this repo', () => {
  it('has a readable name for every declared secret, per codebase', () => {
    const all = codebaseSecrets();
    expect([...all.values()].flatMap((d) => d.unresolved)).toEqual([]);
    // Straight, spread, mapped and nested declarations, in that order.
    expect(all.get('maple-square-webhook')?.names).toContain(
      'SQUARE_WEBHOOK_SIGNATURE_KEY',
    );
    expect(all.get('maple-square')?.names).toContain('MT_SQUARE_ACCESS_TOKEN');
    expect(all.get('maple-sync')?.names).toContain('WEBFLOW_API_TOKEN');
    expect(all.get('maple-square')?.names).toContain('ETSY_SHARED_SECRET');
    expect(all.get('maple-calendar')?.names).toEqual([]);
  }, 30_000);
});

describe('matrixCodebases', () => {
  it('lists each codebase in a deploy matrix once', () => {
    const matrix = JSON.stringify({
      include: [
        { functions: 'functions:maple-core:artists,functions:maple-core:rooms' },
        { functions: 'functions:maple-square:giftCards' },
      ],
    });
    expect(matrixCodebases(matrix)).toEqual(['maple-core', 'maple-square']);
  });

  it('accepts an empty matrix', () => {
    expect(matrixCodebases('')).toEqual([]);
    expect(matrixCodebases('{"include":[]}')).toEqual([]);
  });
});

/** Answers the secret request, then the latest-version request. */
const secretManager = (...answers: Array<number | { state: string }>) => {
  const queue = [...answers];
  return vi.fn(async (_url: string, _init: RequestInit) => {
    const next = queue.shift() ?? 500;
    return typeof next === 'number'
      ? new Response('{}', { status: next })
      : Response.json(next);
  });
};

describe('secretState', () => {
  const state = (fetchFn: ReturnType<typeof secretManager>) =>
    secretState('demo-project', 'A', 'token', fetchFn);

  it('passes an existing secret with an enabled latest version', async () => {
    const fetchFn = secretManager(200, { state: 'ENABLED' });
    expect(await state(fetchFn)).toEqual({ kind: 'ok' });
    // Metadata only: reading a value would be a `:access` request.
    expect(fetchFn.mock.calls.map(([url]) => url)).toEqual([
      'https://secretmanager.googleapis.com/v1/projects/demo-project/secrets/A',
      'https://secretmanager.googleapis.com/v1/projects/demo-project/secrets/A/versions/latest',
    ]);
  });

  it.each([
    ['no secret', secretManager(404)],
    ['a secret with no version', secretManager(200, 404)],
    ['a disabled version', secretManager(200, { state: 'DISABLED' })],
    ['a destroyed version', secretManager(200, { state: 'DESTROYED' })],
  ])('reports %s as missing', async (_name, fetchFn) => {
    expect((await state(fetchFn)).kind).toBe('missing');
  });

  it.each([401, 403, 429, 503])(
    'does not call HTTP %i a missing secret',
    async (status) => {
      expect((await state(secretManager(status))).kind).toBe('unknown');
      expect((await state(secretManager(200, status))).kind).toBe('unknown');
    },
  );

  it('does not call a network failure a missing secret', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error('fetch failed'));
    expect(await state(fetchFn)).toEqual({
      kind: 'unknown',
      reason: 'fetch failed',
    });
  });
});

describe('checkProject', () => {
  it('names the missing secret and the command that sets it', async () => {
    const { missing, lines } = await checkProject(
      'demo-project',
      ['A', 'B'],
      'token',
      secretManager(404, 200, { state: 'ENABLED' }),
    );
    expect(missing).toEqual(['A']);
    expect(lines[0]).toContain(
      'firebase functions:secrets:set A --project demo-project',
    );
    expect(lines[1]).toContain('ok  B');
  });

  it('only warns when it has no token or no permission', async () => {
    const noToken = await checkProject('demo-project', ['A'], undefined);
    const denied = await checkProject(
      'demo-project',
      ['A'],
      'token',
      secretManager(403),
    );
    for (const { missing, lines } of [noToken, denied]) {
      expect(missing).toEqual([]);
      expect(lines[0]).toMatch(/^::warning::/);
    }
  });
});

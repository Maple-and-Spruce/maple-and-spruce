import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  checkDrift,
  decideScope,
  envScope,
  gitLookups,
  lastGreenRun,
  type Job,
  type Lookups,
  type WorkflowRun,
} from './deploy-scope';

/**
 * History is a list of commits, oldest first, with HEAD last. A run's id doubles
 * as its start time unless `startedAt` says otherwise (a re-run).
 */
function run(
  id: number,
  sha: string,
  conclusion: string | null,
  extra: { startedAt?: number; status?: string } = {},
): WorkflowRun {
  return {
    id,
    head_sha: sha,
    status: extra.status ?? 'completed',
    conclusion,
    run_started_at: new Date((extra.startedAt ?? id) * 60_000).toISOString(),
  };
}

const DEV_FAILED: Job[] = [
  { name: 'deploy_scope', conclusion: 'success' },
  { name: 'prepare_and_build', conclusion: 'success' },
  { name: 'deploy_functions_dev', conclusion: 'skipped' },
  { name: 'deploy_vercel_dev', conclusion: 'failure' },
  { name: 'deploy_functions_prod', conclusion: 'skipped' },
];
const PROD_FAILED: Job[] = [
  {
    name: 'deploy_functions_dev (functions:maple-core:getArtists)',
    conclusion: 'success',
  },
  {
    name: 'deploy_functions_prod (functions:maple-core:getArtists)',
    conclusion: 'failure',
  },
];

function lookups(
  history: string[],
  files: Record<string, string[]> = {},
  jobs: Record<number, Job[]> = {},
): Lookups {
  return {
    jobs: (id) => jobs[id] ?? DEV_FAILED,
    isInHistory: (sha) => history.includes(sha),
    commitsSince: (base) => history.slice(history.indexOf(base) + 1),
    filesChangedBy: (commit) => files[commit] ?? [],
    fileAt: () => '',
    filesNaming: () => [],
  };
}

const PUSH = { runId: 99, manual: false, deployAll: false };

describe('decideScope', () => {
  it('covers just this merge when the previous run was green', () => {
    const scope = decideScope(
      [run(1, 'a', 'success'), run(99, 'b', null, { status: 'in_progress' })],
      PUSH,
      lookups(['a', 'b']),
    );
    expect(scope).toMatchObject({
      deployAll: false,
      base: 'a',
      commits: ['b'],
      skipUnchanged: true,
      indexesChanged: false,
      rulesChanged: false,
      hostingChanged: false,
      envDev: [],
      envProd: [],
    });
  });

  it('includes an env change from a run that failed before production', () => {
    const scope = decideScope(
      [run(1, 'a', 'success'), run(2, 'b', 'failure')],
      PUSH,
      {
        ...lookups(['a', 'b', 'c'], { b: ['.env.prod'] }),
        fileAt: (_, side) => (side === 'before' ? 'URL=old' : 'URL=new'),
        filesNaming: () => ['libs/x/src/x.ts'],
      },
    );
    expect(scope).toMatchObject({ envDev: [], envProd: ['libs/x/src/x.ts'] });
  });

  it('includes the merge of a run that failed before production (#407)', () => {
    const scope = decideScope(
      [run(1, 'a', 'success'), run(2, 'b', 'failure')],
      PUSH,
      lookups(['a', 'b', 'c'], {
        b: ['firestore.indexes.json', 'storage.rules', 'public/index.html'],
      }),
    );
    expect(scope).toMatchObject({
      commits: ['b', 'c'],
      skipUnchanged: true,
      indexesChanged: true,
      rulesChanged: true,
      hostingChanged: true,
    });
  });

  it('includes a merge whose run was cancelled while queued', () => {
    const scope = decideScope(
      [run(1, 'a', 'success'), run(2, 'b', 'cancelled')],
      PUSH,
      lookups(['a', 'b', 'c'], {}, { 2: [] }),
    );
    expect(scope).toMatchObject({ commits: ['b', 'c'], skipUnchanged: true });
  });

  it('does not skip unchanged bundles after a failed production deploy', () => {
    const scope = decideScope(
      [run(1, 'a', 'success'), run(2, 'b', 'failure')],
      PUSH,
      lookups(['a', 'b', 'revert-b'], {}, { 2: PROD_FAILED }),
    );
    expect(scope).toMatchObject({
      commits: ['b', 'revert-b'],
      skipUnchanged: false,
    });
  });

  it('does not skip unchanged bundles when only dev got the failed code', () => {
    const scope = decideScope(
      [run(1, 'a', 'success'), run(2, 'b', 'failure')],
      PUSH,
      lookups(
        ['a', 'b', 'c'],
        {},
        {
          2: [
            { name: 'deploy_functions_dev (x)', conclusion: 'success' },
            { name: 'e2e_dev', conclusion: 'failure' },
            { name: 'deploy_functions_prod', conclusion: 'skipped' },
          ],
        },
      ),
    );
    expect(scope.skipUnchanged).toBe(false);
  });

  it('skips unchanged bundles again once a later run went green', () => {
    const scope = decideScope(
      [run(1, 'a', 'success'), run(2, 'b', 'failure'), run(3, 'c', 'success')],
      PUSH,
      lookups(['a', 'b', 'c', 'd'], {}, { 2: PROD_FAILED }),
    );
    expect(scope).toMatchObject({
      base: 'c',
      commits: ['d'],
      skipUnchanged: true,
    });
  });

  it('starts from an old run that was re-run after a newer one', () => {
    // Re-running a rolled production back to it, so b has to ship again.
    const scope = decideScope(
      [run(1, 'a', 'success', { startedAt: 5 }), run(2, 'b', 'success')],
      PUSH,
      lookups(['a', 'b', 'c']),
    );
    expect(scope).toMatchObject({ base: 'a', commits: ['b', 'c'] });
  });

  it.each([
    [
      'deploy_all is requested',
      [run(1, 'a', 'success')],
      { ...PUSH, deployAll: true },
    ],
    ['no green run is found', [run(1, 'a', 'failure')], PUSH],
    [
      'the last green commit is not in history',
      [run(1, 'elsewhere', 'success')],
      PUSH,
    ],
    [
      'a failed run deployed a commit that is not in history',
      [run(1, 'a', 'success'), run(2, 'elsewhere', 'failure')],
      PUSH,
    ],
    [
      'a re-run of an older commit failed partway',
      [run(1, 'a', 'failure', { startedAt: 5 }), run(2, 'b', 'success')],
      PUSH,
    ],
  ])('deploys everything when %s', (_, runs, current) => {
    expect(decideScope(runs, current, lookups(['a', 'b', 'c']))).toMatchObject({
      deployAll: true,
      base: '',
      commits: [],
      skipUnchanged: false,
      indexesChanged: true,
      rulesChanged: true,
      hostingChanged: true,
      envDev: 'all',
      envProd: 'all',
    });
  });

  it('always deploys indexes, rules and hosting on a manual run', () => {
    const scope = decideScope(
      [run(1, 'a', 'success')],
      { ...PUSH, manual: true },
      lookups(['a']),
    );
    expect(scope).toMatchObject({
      deployAll: false,
      commits: [],
      indexesChanged: true,
      rulesChanged: true,
      hostingChanged: true,
    });
  });

  it('matches only the deployed files, not lookalikes', () => {
    const scope = decideScope(
      [run(1, 'a', 'success')],
      PUSH,
      lookups(['a', 'b'], {
        b: [
          'docs/firestore.indexes.json',
          'x/storage.rules',
          'apps/web/public/a.png',
          'firebase.json.md',
        ],
      }),
    );
    expect(scope).toMatchObject({
      indexesChanged: false,
      rulesChanged: false,
      hostingChanged: false,
    });
  });
});

describe('envScope', () => {
  const NAMING: Record<string, string[]> = {
    ONE: ['libs/one/src/one.ts'],
    SHARED: ['libs/shared/src/a.ts', 'libs/one/src/one.ts'],
    ENTRY: ['apps/functions/src/index.ts', 'libs/one/src/one.ts'],
  };
  const scopeOf = (...edits: [before: string, after: string][]) =>
    envScope(
      '.env.prod',
      edits.map((_, i) => String(i)),
      {
        filesChangedBy: () => ['.env.prod'],
        fileAt: (commit, side) =>
          edits[Number(commit)][side === 'before' ? 0 : 1],
        filesNaming: (key) => NAMING[key] ?? [],
      },
    );

  it('lists the files naming a changed key, and only that key', () => {
    expect(scopeOf(['ONE=1\nSHARED=1', 'ONE=2\nSHARED=1'])).toEqual(NAMING.ONE);
  });

  it.each([
    ['added', '', 'ONE=1'],
    ['removed but still named', 'ONE=1', ''],
    ['changed after an equals sign', 'ONE=a=1', 'ONE=a=2'],
  ])('covers a key that was %s', (_, before, after) => {
    expect(scopeOf([before, after])).toEqual(NAMING.ONE);
  });

  it('combines merges, even when a later one reverts an earlier one', () => {
    expect(
      scopeOf(['ONE=1', 'ONE=2'], ['ONE=2', 'ONE=1'], ['SHARED=1', 'SHARED=2']),
    ).toEqual(['libs/one/src/one.ts', 'libs/shared/src/a.ts']);
  });

  it.each([
    ['comments, blanks and order', '# a\nONE=1\nX=1', 'X=1\n\n# b\nONE=1'],
    ['a removed key nothing names', 'GONE=1', ''],
  ])('deploys nothing for %s', (_, before, after) => {
    expect(scopeOf([before, after])).toEqual([]);
  });

  it.each([
    ['a set key nothing names', '', 'UNKNOWN=1'],
    ['a key named by an entry point', 'ENTRY=1', 'ENTRY=2'],
    ['a line that is not KEY=value', 'ONE=1', 'ONE="1\nsecond line"'],
  ])('deploys all functions for %s', (_, before, after) => {
    expect(scopeOf([before, after])).toBe('all');
  });

  it('ignores merges that left the file alone', () => {
    expect(
      envScope('.env.prod', ['a'], {
        ...lookups(['a'], { a: ['.env.dev', 'docs/.env.prod'] }),
        fileAt: () => {
          throw new Error('should not be read');
        },
      }),
    ).toEqual([]);
  });
});

describe('gitLookups', () => {
  let repo: string;
  let cwd: string;

  const git = (...args: string[]): string =>
    // eslint-disable-next-line sonarjs/no-os-command-from-path
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const commit = (file: string, content: string): string => {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), content);
    git('add', '-A');
    git('commit', '-q', '-m', content);
    return git('rev-parse', 'HEAD');
  };

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'deploy-scope-spec-'));
    cwd = process.cwd();
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'spec@example.com');
    git('config', 'user.name', 'Spec');
    process.chdir(repo);
  });

  afterEach(() => {
    process.chdir(cwd);
    rmSync(repo, { recursive: true, force: true });
  });

  it('still sees a file that was changed and then reverted', () => {
    const base = commit('firestore.rules', 'v1');
    const bad = commit('firestore.rules', 'v2');
    const revert = commit('firestore.rules', 'v1');
    // The combined diff is empty, which is what a base..HEAD scope would see.
    expect(git('diff', '--name-only', base, 'HEAD')).toBe('');

    const scope = decideScope(
      [run(1, base, 'success'), run(2, bad, 'failure')],
      PUSH,
      {
        ...gitLookups,
        jobs: () => PROD_FAILED,
      },
    );

    expect(scope).toMatchObject({ commits: [bad, revert], rulesChanged: true });
  });

  it('reads an env file before and after the commit that added it', () => {
    commit('a', '1');
    const added = commit('.env.prod', 'URL=1');
    expect(gitLookups.fileAt(added, 'before', '.env.prod')).toBe('');
    expect(gitLookups.fileAt(added, 'after', '.env.prod')).toBe('URL=1');
  });

  it('finds the deployable source naming a key as a whole word', () => {
    commit('libs/x/src/lib/x.ts', "defineString('URL')");
    commit('libs/x/src/lib/x.spec.ts', "'URL'");
    commit('libs/y/src/y.ts', "'BASE_URL'");
    commit('libs/x/README.md', 'URL');
    commit('apps/functions-sync/src/index.ts', 'env.URL');
    commit('apps/functions-integration-tests-x/src/setup.ts', 'env.URL');
    commit('apps/web/src/a.ts', 'env.URL');
    expect(gitLookups.filesNaming('URL')).toEqual([
      'apps/functions-sync/src/index.ts',
      'libs/x/src/lib/x.ts',
    ]);
    expect(gitLookups.filesNaming('MISSING')).toEqual([]);
  });

  it('treats an unknown commit as not in history', () => {
    commit('a', '1');
    expect(
      gitLookups.isInHistory('deadbeefdeadbeefdeadbeefdeadbeefdeadbeef'),
    ).toBe(false);
  });

  it('treats a commit on another branch as not in history', () => {
    commit('a', '1');
    git('checkout', '-q', '-b', 'side');
    const side = commit('a', '2');
    git('checkout', '-q', 'main');
    expect(gitLookups.isInHistory(side)).toBe(false);
  });
});

describe('lastGreenRun', () => {
  it('ignores unfinished and unsuccessful runs', () => {
    expect(
      lastGreenRun([
        run(3, 'c', null, { status: 'in_progress' }),
        run(2, 'b', 'failure'),
        run(1, 'a', 'success'),
      ])?.head_sha,
    ).toBe('a');
  });
});

describe('checkDrift', () => {
  it('passes when production is at main', () => {
    expect(checkDrift([run(1, 'a', 'success')], 'a').behind).toBe(false);
  });

  it('fails when the last run failed and nothing is running', () => {
    const drift = checkDrift(
      [run(1, 'a', 'success'), run(2, 'b', 'failure')],
      'b',
    );
    expect(drift.behind).toBe(true);
    expect(drift.message).toContain('last fully successful deploy was a');
  });

  it('fails when no run ever succeeded', () => {
    expect(checkDrift([], 'a').behind).toBe(true);
  });

  it.each(['in_progress', 'queued', 'pending'])(
    'passes while a deploy is %s',
    (status) => {
      expect(
        checkDrift([run(1, 'a', 'success'), run(2, 'b', null, { status })], 'b')
          .behind,
      ).toBe(false);
    },
  );
});

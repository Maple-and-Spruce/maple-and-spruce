#!/usr/bin/env npx tsx
/**
 * What a "Deploy on merge" run has to deploy, and whether production is behind.
 *
 *   npx tsx tools/deploy-scope.ts          # the workflow's deploy_scope job
 *   npx tsx tools/deploy-scope.ts drift    # deploy-drift.yml, daily
 *
 * WHY
 * ---
 * The workflow used to deploy whatever HEAD~1..HEAD changed. When a run failed
 * before production, no later run looked at its commit again, so its changes
 * never shipped (#407: #223 changed maple-sync, and seven green merges later
 * production still had the old code).
 *
 * So a run now covers every merge since the last run that fully succeeded.
 *
 * TWO THINGS THAT ARE EASY TO GET WRONG
 * -------------------------------------
 * 1. The scope is a LIST OF COMMITS, each compared with its own parent, not one
 *    `base..HEAD` diff. If a merge deploys, fails, and is then reverted, the
 *    combined diff is empty while the failed code is still live. Going commit by
 *    commit redeploys it. It also gives each merge exactly the scope it would
 *    have had in a run of its own.
 * 2. "Last" means last STARTED, not last created. Re-running an old run puts old
 *    code live, and the next run has to start from there.
 *
 * 3. nx can't see `.env.dev` / `.env.prod`: they sit at the repo root, in no
 *    project, and are only copied in at deploy time. So for those we find the
 *    source files that name each changed key, and the workflow deploys the
 *    functions nx says depend on them. Only key NAMES are ever printed.
 *
 * Any doubt means "deploy everything". The worst case is a slow deploy.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const WORKFLOW = 'firebase-functions-merge.yml';

/** The fields we read from GitHub's "list workflow runs" response. */
export interface WorkflowRun {
  id: number;
  head_sha: string;
  status: string;
  conclusion: string | null;
  /** Start of the latest attempt, so it moves when a run is re-run. */
  run_started_at: string;
}

export interface Job {
  name: string;
  conclusion: string | null;
}

/** The lookups the decision needs, passed in so the spec can fake them. */
export interface Lookups {
  /** Jobs of every attempt of a run. */
  jobs(runId: number): Job[];
  /** Whether `sha` is HEAD or one of its ancestors. False if it isn't available. */
  isInHistory(sha: string): boolean;
  /** Mainline commits after `base`, up to and including HEAD, oldest first. */
  commitsSince(base: string): string[];
  /** Files a commit changed, compared with its first parent. */
  filesChangedBy(commit: string): string[];
  /** Content of a file at a commit, or at its first parent. '' if missing. */
  fileAt(commit: string, side: 'before' | 'after', file: string): string;
  /** Deployable source files at HEAD that name an env key. */
  filesNaming(key: string): string[];
}

/**
 * What an env file change has to redeploy: nothing (`[]`), every function
 * (`'all'`), or the functions that depend on these source files.
 */
export type EnvScope = 'all' | string[];

export interface DeployScope {
  /** Deploy everything, whatever changed. */
  deployAll: boolean;
  /** Commit of the last fully successful run, or '' when deploying everything. */
  base: string;
  /** The merges to deploy, oldest first. Empty when deploying everything. */
  commits: string[];
  /** Whether a function bundle identical to `base`'s may be left alone. */
  skipUnchanged: boolean;
  indexesChanged: boolean;
  rulesChanged: boolean;
  hostingChanged: boolean;
  /** For the dev deploy, from `.env.dev`. */
  envDev: EnvScope;
  /** For the prod deploy, from `.env.prod`. */
  envProd: EnvScope;
  reason: string;
}

const byStart = (a: WorkflowRun, b: WorkflowRun): number =>
  Date.parse(a.run_started_at) - Date.parse(b.run_started_at);

/** The most recently started run that fully succeeded. */
export function lastGreenRun(runs: WorkflowRun[]): WorkflowRun | undefined {
  return runs
    .filter((run) => run.status === 'completed' && run.conclusion === 'success')
    .sort(byStart)
    .at(-1);
}

const ran = (job: Job): boolean => job.conclusion !== 'skipped';
const deploysFunctions = (job: Job): boolean =>
  /^deploy_functions_(dev|prod)\b/.test(job.name);

/** An env file as key -> value, or undefined if a line isn't `KEY=value`. */
function parseEnv(text: string): Map<string, string> | undefined {
  const values = new Map<string, string>();
  for (const line of text.split('\n').map((raw) => raw.trim())) {
    if (!line || line.startsWith('#')) continue;
    const at = line.indexOf('=');
    const key = line.slice(0, Math.max(at, 0)).trim();
    if (!/^\w+$/.test(key)) return undefined;
    values.set(key, line.slice(at + 1));
  }
  return values;
}

/** What one changed key affects. */
function keyScope(naming: string[], isSet: boolean): EnvScope {
  // Set, but named nowhere: we can't tell what reads it. A removed key is fine,
  // as the merge that dropped its last use redeploys that code by itself.
  if (naming.length === 0) return isSet ? 'all' : [];
  // An entry point belongs to every function in its codebase.
  return naming.every((source) => source.startsWith('libs/')) ? naming : 'all';
}

/** The functions affected by what `commits` did to one env file. */
export function envScope(
  file: string,
  commits: string[],
  lookups: Pick<Lookups, 'filesChangedBy' | 'fileAt' | 'filesNaming'>,
): EnvScope {
  const sources = new Set<string>();
  const edits = commits.filter((commit) =>
    lookups.filesChangedBy(commit).includes(file),
  );
  for (const commit of edits) {
    const before = parseEnv(lookups.fileAt(commit, 'before', file));
    const after = parseEnv(lookups.fileAt(commit, 'after', file));
    if (!before || !after) return 'all';

    const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
      (key) => before.get(key) !== after.get(key),
    );
    for (const key of changed) {
      const scope = keyScope(lookups.filesNaming(key), after.has(key));
      if (scope === 'all') return 'all';
      scope.forEach((source) => sources.add(source));
    }
  }
  return [...sources].sort();
}

export function decideScope(
  runs: WorkflowRun[],
  current: { runId: number; manual: boolean; deployAll: boolean },
  lookups: Lookups,
): DeployScope {
  const everything = (reason: string): DeployScope => ({
    deployAll: true,
    base: '',
    commits: [],
    skipUnchanged: false,
    indexesChanged: true,
    rulesChanged: true,
    hostingChanged: true,
    envDev: 'all',
    envProd: 'all',
    reason,
  });

  if (current.deployAll) return everything('deploy_all was requested');

  const others = runs.filter((run) => run.id !== current.runId);
  const green = lastGreenRun(others);
  if (!green) return everything('no fully successful run was found');
  if (!lookups.isInHistory(green.head_sha)) {
    return everything(
      `the last green commit ${green.head_sha} is not in this commit's history (a rollback, or another branch)`,
    );
  }

  // Runs since then that didn't succeed may have left their code live. One
  // cancelled while still queued has no jobs and touched nothing.
  const unfinished = others
    .filter(
      (run) =>
        run.id !== green.id &&
        run.status === 'completed' &&
        byStart(run, green) >= 0,
    )
    .map((run) => ({ run, jobs: lookups.jobs(run.id).filter(ran) }))
    .filter(({ jobs }) => jobs.length > 0);

  const stray = unfinished.find(
    ({ run }) => !lookups.isInHistory(run.head_sha),
  );
  if (stray) {
    return everything(
      `run ${stray.run.id} failed deploying ${stray.run.head_sha}, which is not in this commit's history`,
    );
  }
  // The other half of the same problem: re-running an old run, which fails
  // partway, can put code from BEFORE the last green commit live.
  const commits = lookups.commitsSince(green.head_sha);
  const rolledBack = unfinished.find(
    ({ run }) =>
      run.head_sha !== green.head_sha && !commits.includes(run.head_sha),
  );
  if (rolledBack) {
    return everything(
      `run ${rolledBack.run.id} failed deploying ${rolledBack.run.head_sha}, which is older than the last green commit`,
    );
  }

  // `skip unchanged` compares with the last green bundle. Once a later run has
  // deployed functions and failed, that is no longer what's live: a revert would
  // match the old bundle and be skipped. That holds for dev as much as prod.
  const functionsLeftLive = unfinished.find(({ jobs }) =>
    jobs.some(deploysFunctions),
  );

  const files = commits.flatMap((commit) => lookups.filesChangedBy(commit));
  const changed = (pattern: RegExp): boolean =>
    current.manual || files.some((file) => pattern.test(file));

  return {
    deployAll: false,
    base: green.head_sha,
    commits,
    skipUnchanged: !functionsLeftLive,
    indexesChanged: changed(/^firestore\.indexes\.json$/),
    rulesChanged: changed(/^(firestore|storage)\.rules$/),
    hostingChanged: changed(/^firebase\.json$|^public\//),
    envDev: envScope('.env.dev', commits, lookups),
    envProd: envScope('.env.prod', commits, lookups),
    reason: functionsLeftLive
      ? `run ${functionsLeftLive.run.id} deployed functions and then failed, so unchanged bundles are redeployed too`
      : `${commits.length} merge(s) since the last green run`,
  };
}

export interface Drift {
  behind: boolean;
  message: string;
}

/** Whether `main` has merges production doesn't, with no deploy on the way. */
export function checkDrift(runs: WorkflowRun[], head: string): Drift {
  const green = lastGreenRun(runs);
  if (green?.head_sha === head) {
    return { behind: false, message: `Production is at main (${head}).` };
  }
  const active = runs.find((run) => run.status !== 'completed');
  if (active) {
    return {
      behind: false,
      message: `Run ${active.id} is ${active.status}; not checking further.`,
    };
  }
  return {
    behind: true,
    message:
      `main is at ${head}, but the last fully successful deploy was ` +
      `${green?.head_sha ?? 'not found'} and none is running. ` +
      'Fix or re-run the latest "Deploy on merge" run, or start it by hand: ' +
      'it covers everything since the last successful one.',
  };
}

// --- GitHub, git, and output -------------------------------------------------

function git(...args: string[]): string {
  // oxlint-disable-next-line sonarjs/no-os-command-from-path
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
}

const lines = (text: string): string[] => text.split('\n').filter(Boolean);

function api<T>(path: string): T {
  const url = `repos/${process.env.GITHUB_REPOSITORY}/actions/${path}`;
  for (let attempt = 1; ; attempt++) {
    try {
      // oxlint-disable-next-line sonarjs/no-os-command-from-path
      const out = execFileSync('gh', ['api', url], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      });
      return JSON.parse(out) as T;
    } catch (error) {
      if (attempt === 3) throw error;
    }
  }
}

/** Every branch, not only main: a manual run from a branch deploys too. */
const listRuns = (): WorkflowRun[] =>
  api<{ workflow_runs: WorkflowRun[] }>(
    `workflows/${WORKFLOW}/runs?per_page=100`,
  ).workflow_runs;

export const gitLookups: Omit<Lookups, 'jobs'> = {
  isInHistory(sha) {
    try {
      git('merge-base', '--is-ancestor', sha, 'HEAD');
      return true;
    } catch {
      return false;
    }
  },
  commitsSince: (base) =>
    lines(git('rev-list', '--first-parent', '--reverse', `${base}..HEAD`)),
  // --no-renames, so moving a file away counts as changing it.
  filesChangedBy: (commit) =>
    lines(git('diff', '--name-only', '--no-renames', `${commit}^1`, commit)),
  fileAt(commit, side, file) {
    const rev = side === 'before' ? `${commit}^1` : commit;
    // Missing is normal (the commit added or deleted it); other errors throw.
    return git('ls-tree', '--name-only', rev, '--', file)
      ? git('show', `${rev}:${file}`)
      : '';
  },
  filesNaming: (key) => {
    try {
      return lines(
        git(
          'grep',
          ...['--name-only', '--word-regexp', '--fixed-strings', key, '--'],
          ...['libs/*.ts', 'libs/*.tsx', 'apps/functions*.ts'],
          ...[':!*.spec.ts', ':!*.spec.tsx', ':!*.test.ts'],
          ':!apps/functions-integration-tests-*',
        ),
      );
    } catch (error) {
      // git grep exits 1 when it finds nothing.
      if ((error as { status?: number }).status === 1) return [];
      throw error;
    }
  },
};

const envOutput = (scope: EnvScope): string =>
  scope === 'all' ? scope : scope.join(',');

function runScope(): void {
  const decide = (runs: WorkflowRun[]): DeployScope =>
    decideScope(
      runs,
      {
        runId: Number(process.env.GITHUB_RUN_ID),
        manual: process.env.GITHUB_EVENT_NAME === 'workflow_dispatch',
        deployAll: process.env.DEPLOY_ALL === 'true',
      },
      {
        ...gitLookups,
        jobs: (id) =>
          api<{ jobs: Job[] }>(`runs/${id}/jobs?filter=all&per_page=100`).jobs,
      },
    );
  let scope: DeployScope;
  try {
    scope = decide(listRuns());
  } catch (error) {
    console.log(
      `::warning::Could not look up earlier runs, so deploying everything: ${error}`,
    );
    scope = decide([]);
  }

  const outputs = [
    `deploy_all=${scope.deployAll}`,
    `base=${scope.base}`,
    `commits=${scope.commits.join(' ')}`,
    `skip_unchanged=${scope.skipUnchanged}`,
    `indexes_changed=${scope.indexesChanged}`,
    `rules_changed=${scope.rulesChanged}`,
    `hosting_changed=${scope.hostingChanged}`,
    `env_dev=${envOutput(scope.envDev)}`,
    `env_prod=${envOutput(scope.envProd)}`,
  ];
  console.log([scope.reason, ...outputs].join('\n'));
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `${outputs.join('\n')}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const what = scope.deployAll
      ? '**everything**'
      : scope.commits.map((commit) => `\`${commit.slice(0, 8)}\``).join(', ') ||
        'no merges';
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### Deploy scope\n- Covers: ${what}\n- Last green: \`${scope.base || 'none'}\`\n- ${scope.reason}\n`,
    );
  }
}

function runDrift(): void {
  const { behind, message } = checkDrift(listRuns(), git('rev-parse', 'HEAD'));
  console.log(
    behind ? `::error title=Production is behind main::${message}` : message,
  );
  if (behind) process.exitCode = 1;
}

if (require.main === module) {
  if (process.argv[2] === 'drift') runDrift();
  else runScope();
}

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = join(__dirname, 'vercel-deploy.sh');

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'vercel-deploy-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

/** Run the script against a fake `vercel` that behaves per attempt. */
function run(attempts: Array<{ exit: number; output: string }>) {
  const calls = join(dir, 'calls');
  attempts.forEach(({ output }, i) =>
    writeFileSync(join(dir, `out-${i + 1}`), output),
  );
  const stub = join(dir, 'vercel');
  writeFileSync(
    stub,
    [
      '#!/usr/bin/env bash',
      `echo "$*" >> "${calls}"`,
      `n=$(wc -l < "${calls}" | tr -d ' ')`,
      `cat "${dir}/out-$n" >&2`,
      `codes=(${attempts.map((a) => a.exit).join(' ')})`,
      'exit "${codes[$((n - 1))]}"',
    ].join('\n'),
  );
  chmodSync(stub, 0o755);

  // `bash -e`, as GitHub Actions runs it.
  const result = spawnSync(
    '/bin/bash',
    ['-ec', `"${SCRIPT}" --prebuilt --prod --archive=tgz`],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        VERCEL_TOKEN: 'fake-token',
        VERCEL_DEPLOY_CMD: stub,
        VERCEL_DEPLOY_RETRY_BACKOFF: '0',
      },
    },
  );
  return {
    status: result.status,
    output: result.stdout + result.stderr,
    calls: existsSync(calls)
      ? readFileSync(calls, 'utf8').trim().split('\n')
      : [],
  };
}

const FETCH_FAILED = {
  exit: 1,
  output: 'Uploading [====================] (80MB/80MB)\nError: fetch failed\n',
};
const OK = { exit: 0, output: 'https://example.vercel.app\n' };

describe('vercel-deploy.sh', () => {
  it('deploys once when it works, passing the arguments through', () => {
    const { status, calls } = run([OK]);
    expect(status).toBe(0);
    expect(calls).toEqual([
      'deploy --prebuilt --prod --archive=tgz --token=fake-token',
    ]);
  });

  it('retries the dropped finalize call', () => {
    const { status, calls, output } = run([FETCH_FAILED, OK]);
    expect(status).toBe(0);
    expect(calls).toHaveLength(2);
    expect(output).toContain('retrying');
  });

  it('sees the error through colour codes', () => {
    const coloured = {
      exit: 1,
      output: '\u001b[31mError:\u001b[39m read ECONNRESET\n',
    };
    expect(run([coloured, OK]).status).toBe(0);
  });

  it('gives up after three network failures and keeps the exit code', () => {
    const { status, calls } = run(Array(3).fill({ ...FETCH_FAILED, exit: 7 }));
    expect(status).toBe(7);
    expect(calls).toHaveLength(3);
  });

  it.each([
    ['a failed build', 'Error: Command "pnpm build" exited with 1\n'],
    ['a rejected token', 'Error: The specified token is not valid.\n'],
    ['a failure with no Error line', 'something odd\n'],
    [
      'a network word outside the Error line',
      'warn: fetch failed for a font\nError: Command "pnpm build" exited with 1\n',
    ],
    [
      'a network error next to a real one',
      'Error: fetch failed\nError: Command "pnpm build" exited with 1\n',
    ],
  ])('does not retry %s', (_name, output) => {
    const result = run([{ exit: 3, output }, OK]);
    expect(result.status).toBe(3);
    expect(result.calls).toHaveLength(1);
  });

  it('refuses to run without a token', () => {
    const result = spawnSync('/bin/bash', [SCRIPT], {
      encoding: 'utf8',
      env: { ...process.env, VERCEL_TOKEN: '' },
    });
    expect(result.status).toBe(2);
  });
});

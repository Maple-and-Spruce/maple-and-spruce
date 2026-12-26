#!/usr/bin/env npx tsx
/**
 * Every secret a function declares has a value in the project we deploy to.
 *
 * WHY
 * ---
 * `defineSecret('X')` builds, typechecks and passes every test whether or not X
 * exists in Secret Manager. `firebase deploy` finds out, after merge, and
 * refuses the whole codebase:
 *
 *     Error: In non-interactive mode but have no value for the secret: X
 *
 * That took every other maple-square function down with MT_SQUARE_ACCESS_TOKEN,
 * which was set in dev but not in prod (#44). It surfaces at the very end, once
 * dev has deployed and the E2E suites have run.
 *
 * TWO MODES
 * ---------
 *   npx tsx tools/check-firebase-secrets.ts --list
 *
 * No credentials. Prints the secrets each codebase declares, and fails if a
 * name can't be read from the source, because the second mode would miss it.
 * Runs on PRs.
 *
 *   SECRET_CHECK_TOKEN=... npx tsx tools/check-firebase-secrets.ts \
 *     --project maple-and-spruce --matrix '{"include":[{"functions":"functions:maple-core:artists"}]}'
 *
 * Asks Secret Manager about the codebases in a deploy matrix. Runs in the merge
 * workflow, which already holds the credentials; PR runs never get them.
 *
 * It makes the same two metadata requests per secret that `firebase deploy`
 * makes (firebase-tools `getSecretMetadata`), with the same service account, so
 * it needs no permission the deploy doesn't already use. Metadata only: it
 * never calls `:access`, so it never sees a value.
 *
 * Only a definite "missing" fails. No token, no permission or a network error
 * is a warning: those say nothing about the secret, and the deploy itself is
 * still there to catch it.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';

const REPO_ROOT = path.resolve(__dirname, '..');

/** The builder behind `.usingSecrets(...)`: its callers supply the names. */
const SECRET_BUILDER = 'libs/firebase/functions/src/lib/functions.utility.ts';

const DECLARING_CALLS = new Set([
  'defineSecret',
  'defineJsonSecret',
  'usingSecrets',
]);

// ---------------------------------------------------------------------------
// Which secrets does a codebase declare?
// ---------------------------------------------------------------------------

export interface DeclaredSecrets {
  names: string[];
  /** Call sites whose names could not be read, as `file:line`. */
  unresolved: string[];
}

function unwrap(expr: ts.Expression): ts.Expression {
  let node = expr;
  while (
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node) ||
    ts.isParenthesizedExpression(node)
  ) {
    node = node.expression;
  }
  return node;
}

/**
 * The array behind a callback parameter:
 * `NAMES.map((name) => defineSecret(name))` -> the `NAMES` expression.
 */
function mappedArray(param: ts.Identifier): ts.Expression | undefined {
  for (let node: ts.Node = param; node.parent; node = node.parent) {
    if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) continue;
    const first = node.parameters[0]?.name;
    if (!first || !ts.isIdentifier(first) || first.text !== param.text) continue;
    const call = node.parent;
    return ts.isCallExpression(call) &&
      ts.isPropertyAccessExpression(call.expression) &&
      call.expression.name.text === 'map'
      ? call.expression.expression
      : undefined;
  }
  return undefined;
}

/** Read the secret names declared across a set of source files. */
export function declaredSecrets(sources: Map<string, string>): DeclaredSecrets {
  const files = [...sources]
    .filter(([file]) => file !== SECRET_BUILDER)
    .map(([file, text]) =>
      ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true),
    );

  const each = (sf: ts.SourceFile, visit: (node: ts.Node) => void): void => {
    const walk = (node: ts.Node): void => {
      visit(node);
      ts.forEachChild(node, walk);
    };
    walk(sf);
  };

  // `const SQUARE_SECRET_NAMES = ['…'] as const`, wherever it lives.
  const arrays = new Map<string, ts.ArrayLiteralExpression[]>();
  for (const sf of files) {
    each(sf, (node) => {
      if (
        !ts.isVariableDeclaration(node) ||
        !ts.isIdentifier(node.name) ||
        !node.initializer
      )
        return;
      const value = unwrap(node.initializer);
      if (!ts.isArrayLiteralExpression(value)) return;
      const name = node.name.text;
      arrays.set(name, [...(arrays.get(name) ?? []), value]);
    });
  }

  /** The strings in an array, or in the constant holding it. */
  const arrayValues = (expr: ts.Expression): string[] | undefined => {
    const node = unwrap(expr);
    if (ts.isIdentifier(node)) {
      // Two constants sharing a name can't be told apart here: unreadable.
      const found = arrays.get(node.text) ?? [];
      return found.length === 1 ? arrayValues(found[0]) : undefined;
    }
    if (!ts.isArrayLiteralExpression(node)) return undefined;
    const items = node.elements.map((el) =>
      ts.isSpreadElement(el)
        ? arrayValues(el.expression)
        : ts.isStringLiteralLike(el)
          ? [el.text]
          : undefined,
    );
    return items.every((i): i is string[] => i !== undefined)
      ? items.flat()
      : undefined;
  };
  const argNames = (arg: ts.Expression): string[] | undefined => {
    if (ts.isStringLiteralLike(arg)) return [arg.text];
    if (ts.isSpreadElement(arg)) return arrayValues(arg.expression);
    if (ts.isIdentifier(arg)) {
      const mapped = mappedArray(arg);
      return mapped && arrayValues(mapped);
    }
    return undefined;
  };

  const names = new Set<string>();
  const unresolved: string[] = [];
  for (const sf of files) {
    each(sf, (node) => {
      if (!ts.isCallExpression(node)) return;
      const callee = node.expression;
      const called = ts.isIdentifier(callee)
        ? callee.text
        : ts.isPropertyAccessExpression(callee)
          ? callee.name.text
          : '';
      if (!DECLARING_CALLS.has(called)) return;
      // `defineJsonSecret('X', options)`: only the first argument is a name.
      const args =
        called === 'usingSecrets'
          ? [...node.arguments]
          : node.arguments.slice(0, 1);
      for (const arg of args) {
        const found = argNames(arg);
        if (found) found.forEach((n) => names.add(n));
        else {
          const { line } = sf.getLineAndCharacterOfPosition(arg.getStart());
          unresolved.push(`${sf.fileName}:${line + 1}`);
        }
      }
    });
  }
  return { names: [...names].sort(), unresolved };
}

/**
 * Every repo source file an entry point pulls in, as path -> text. This is what
 * ends up in the codebase's bundle, and firebase wants a value for every secret
 * the bundle declares, whichever functions `--only` names.
 */
function reachableSources(entry: string): Map<string, string> {
  const { config } = ts.readConfigFile(
    path.join(REPO_ROOT, 'tsconfig.base.json'),
    ts.sys.readFile,
  );
  const options: ts.CompilerOptions = {
    paths: config.compilerOptions.paths,
    pathsBasePath: REPO_ROOT,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    module: ts.ModuleKind.ESNext,
  };
  const out = new Map<string, string>();
  const queue = [path.join(REPO_ROOT, entry)];
  for (let file = queue.pop(); file; file = queue.pop()) {
    const rel = path.relative(REPO_ROOT, file);
    if (out.has(rel)) continue;
    const text = fs.readFileSync(file, 'utf8');
    out.set(rel, text);
    for (const { fileName } of ts.preProcessFile(text).importedFiles) {
      if (!fileName.startsWith('.') && !fileName.startsWith('@maple/')) continue;
      const resolved = ts.resolveModuleName(fileName, file, options, ts.sys)
        .resolvedModule?.resolvedFileName;
      if (resolved && /\.tsx?$/.test(resolved) && !resolved.endsWith('.d.ts')) {
        queue.push(resolved);
      }
    }
  }
  return out;
}

export function codebaseSecrets(): Map<string, DeclaredSecrets> {
  const { codebaseProjects } = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, 'function-codebases.json'), 'utf8'),
  ) as { codebaseProjects: Record<string, string> };
  return new Map(
    Object.entries(codebaseProjects).map(([codebase, project]) => [
      codebase,
      declaredSecrets(reachableSources(`apps/${project}/src/index.ts`)),
    ]),
  );
}

// ---------------------------------------------------------------------------
// Do they have a value?
// ---------------------------------------------------------------------------

export type SecretState =
  | { kind: 'ok' }
  | { kind: 'missing'; reason: string }
  | { kind: 'unknown'; reason: string };

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** What `firebase deploy` will find for one secret. Metadata only. */
export async function secretState(
  project: string,
  name: string,
  token: string,
  fetchFn: Fetch = fetch,
): Promise<SecretState> {
  const url = `https://secretmanager.googleapis.com/v1/projects/${project}/secrets/${name}`;
  const get = (target: string): Promise<Response> =>
    fetchFn(target, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });
  try {
    for (const [target, absent] of [
      [url, 'it does not exist'],
      [`${url}/versions/latest`, 'it exists but has no value'],
    ]) {
      const res = await get(target);
      if (res.status === 404) return { kind: 'missing', reason: absent };
      if (!res.ok) return { kind: 'unknown', reason: `HTTP ${res.status}` };
      if (target === url) continue;
      // A deploy uses `latest`, so an older enabled version doesn't help.
      const { state } = (await res.json()) as { state?: string };
      if (state === 'DISABLED' || state === 'DESTROYED') {
        return {
          kind: 'missing',
          reason: `its latest version is ${state.toLowerCase()}`,
        };
      }
    }
    return { kind: 'ok' };
  } catch (error) {
    return {
      kind: 'unknown',
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

/** `{"include":[{"functions":"functions:maple-core:a,…"}]}` -> ['maple-core'] */
export function matrixCodebases(matrix: string): string[] {
  const { include } = JSON.parse(matrix || '{"include":[]}') as {
    include: Array<{ functions: string }>;
  };
  return [
    ...new Set(
      include
        .flatMap(({ functions }) => functions.split(','))
        .map((target) => target.split(':')[1])
        .filter(Boolean),
    ),
  ];
}

export interface CheckResult {
  missing: string[];
  /** Lines for the log, as GitHub workflow commands where they matter. */
  lines: string[];
}

export async function checkProject(
  project: string,
  names: string[],
  token: string | undefined,
  fetchFn: Fetch = fetch,
): Promise<CheckResult> {
  if (names.length === 0) {
    return { missing: [], lines: [`${project}: no secrets to check.`] };
  }
  if (!token) {
    return {
      missing: [],
      lines: [
        `::warning::${project}: no access token, so its secrets were not checked. The deploy will still fail on a missing one.`,
      ],
    };
  }
  const missing: string[] = [];
  const lines: string[] = [];
  for (const name of names) {
    const state = await secretState(project, name, token, fetchFn);
    if (state.kind === 'ok') lines.push(`  ok  ${name}`);
    else if (state.kind === 'unknown') {
      lines.push(
        `::warning::${project}: could not check secret ${name} (${state.reason})`,
      );
    } else {
      missing.push(name);
      lines.push(
        `::error::Secret ${name} is not usable in ${project}: ${state.reason}. ` +
          `Run: firebase functions:secrets:set ${name} --project ${project}`,
      );
    }
  }
  return { missing, lines };
}

// ---------------------------------------------------------------------------

function flag(name: string): string | undefined {
  const at = process.argv.indexOf(`--${name}`);
  return at === -1 ? undefined : process.argv[at + 1];
}

function list(): void {
  let failed = false;
  for (const [codebase, { names, unresolved }] of codebaseSecrets()) {
    console.log(`${codebase}: ${names.join(', ') || '(none)'}`);
    for (const site of unresolved) {
      failed = true;
      console.error(
        `::error::${site} declares a secret whose name can't be read from the source.\n` +
          `  Use a string literal, or a \`const X_SECRET_NAMES = ['…'] as const\`.`,
      );
    }
  }
  if (failed) process.exit(1);
}

async function check(project: string): Promise<void> {
  const all = codebaseSecrets();
  const wanted = matrixCodebases(flag('matrix') ?? '').map((c) => all.get(c));
  const names = [...new Set(wanted.flatMap((d) => d?.names ?? []))].sort();
  for (const site of new Set(wanted.flatMap((d) => d?.unresolved ?? []))) {
    console.log(`::warning::${site}: secret name not readable, not checked`);
  }

  const { missing, lines } = await checkProject(
    project,
    names,
    process.env['SECRET_CHECK_TOKEN'],
  );
  console.log(`Secrets in ${project}:\n${lines.join('\n')}`);
  if (missing.length === 0) return;

  if (process.env['GITHUB_OUTPUT']) {
    fs.appendFileSync(process.env['GITHUB_OUTPUT'], 'missing=true\n');
  }
  console.error(
    `\n${missing.length} secret(s) need a value in ${project}. Set them, then re-run the failed jobs.`,
  );
  process.exitCode = 1;
}

async function main(): Promise<void> {
  const project = flag('project');
  if (!project) return list();
  try {
    await check(project);
  } catch (error) {
    // A bug in this check must not be what stops a deploy.
    console.log(`::warning::Secret check could not run: ${String(error)}`);
  }
}

if (require.main === module) void main();

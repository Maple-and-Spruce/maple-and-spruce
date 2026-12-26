# CI/CD Pipeline

## Package Manager

This project uses **pnpm** (v9.x) via Corepack. The version is pinned in `package.json` under `packageManager`.

All CI workflows use `pnpm/action-setup@v6.1.0` (the first release that can install pnpm 12; the floating `v6` tag lagged behind it), which reads the version from `package.json` automatically.

## PR Build Check

**Workflow**: `.github/workflows/build-check.yml` - Runs on every PR:

**Install-once pattern**: A dedicated `install` job runs `pnpm install --frozen-lockfile` once and saves `node_modules` to cache. All downstream jobs restore from this cache instead of installing independently.

**Two-layer caching**:
- Layer 1: pnpm store (`~/.local/share/pnpm/store/v3`) — cached via `actions/setup-node` with `cache: 'pnpm'`, avoids registry downloads
- Layer 2: `node_modules` — cached via `actions/cache`, avoids install/linking entirely on cache hit

**Jobs** (all depend on `install`):
- Security audit (`tools/security-autofix.ts pr-check`: fails only on advisories the PR adds)
- TypeScript typecheck — `nx affected -t typecheck`
- Build — `nx affected -t build`
- Unit tests with coverage
- Storybook build (`nx affected -t build-storybook`) and interaction tests
- Function wiring (`callable-roles` job): roles, one function per library, warm instances, tsconfig includes and codebase mappings, readable secret names
- Function count ratchet: the functions the entry points export, against `function-count-baseline.json`
- Integration tests (always builds the 4 functions codebases — affected conversion deferred until module boundary tags land)

**Security audit is not a bare `pnpm audit`**: `pnpm audit` POSTs the whole dependency tree to npm's `/-/npm/v1/security/advisories/bulk` endpoint, which times out often enough to fail unrelated PRs — and it exits 1 for that exactly as it does for a real CVE. `tools/run-security-audit.sh` passes pnpm's own `--ignore-registry-errors` (which wraps only the *fetch*, so genuine advisories still fail), retries, and downgrades a sustained outage to a warning annotation rather than a red X. Accepted advisories and version pins live in `pnpm-workspace.yaml` (`audit.ignore` and `overrides`).

**Accepted advisories are rechecked daily.** An id in `audit.ignore` is hidden from `pnpm audit`, so neither the PR job nor the daily fixer ever sees it again, even after a patched release ships. The `Accepted advisories` job in `security-autofix.yml` runs `npx tsx tools/security-autofix.ts recheck-accepted`: it asks GitHub about each accepted id and compares the affected range with the versions in `pnpm-lock.yaml`. It fails, naming the line to change, when an entry is `fixable` (every affected copy has a patched release in its own major: delete the entry and the next daily run fixes it), `partly-fixable` (one major line is patched, another is not: add a scoped override and keep the entry), or `stale` (the advisory was withdrawn, or nothing affected is installed: delete the entry). A patch that exists only across a major version does not end the wait, the same line the fixer's gate draws.

**Advisories already on `main` don't fail PRs.** The PR job compares against the base branch and only fails on advisories the PR introduces. Existing ones are fixed by the daily `security-autofix.yml` workflow, which opens a PR and approves this workflow's run on it (GitHub holds runs on GITHUB_TOKEN-created PRs for approval). If GitHub refuses the approval, it dispatches this workflow on the branch instead, which is why `build-check.yml` also accepts `workflow_dispatch` (checking the whole workspace there), and mirrors the result onto the PR as a commit status, and merges and dispatches `Deploy on merge` when the fix is manifest-only with no major jumps. See ADR-039 and `docs/guides/dependency-overrides.md`.

**Agent-built PRs get two more checks.** `autonomy-lane.yml` (Autonomy lane) fails an `agent-built` PR whose `lane:*` label is weaker than what its diff touches, and `claude-review.yml` (Claude review) has Claude read the diff, comment once, and go red on a blocker. People's PRs pass the first instantly and skip the second. An agent merges only through `tools/agent-merge.sh`, which needs both green. See `docs/process/pipeline.md`.

**Affected detection in PRs**: `nrwl/nx-set-shas@v4` derives the base/head SHAs from the PR event so `nx affected` only rebuilds projects whose source (or transitively a dependency) changed since the merge base. Jobs needing affected detection use `fetch-depth: 0` so the full git history is available.

## Functions Deploy

**Workflow**: `.github/workflows/firebase-functions-merge.yml` — the only deploy pipeline. Per-branch dev deploys (`firebase-functions-dev.yml`) were removed in Phase 2 (#TBD); dev is a post-merge-only environment now.

**Pipeline shape**:

```
merge to main
  ├── deploy_scope       (which merges to deploy: all since the last green run)
  ├── prepare_and_build  (build affected codebases, upload artifacts)
  ├── check_secrets      (each declared secret has a value; a missing prod one stops prod_gate)
  ├── deploy_functions_dev   → maple-and-spruce-dev
  ├── deploy_harness_dev     → maple-spruce-registration-test.web.app
  ├── deploy_vercel_dev      → admin app on dev Vercel project (business-dev.*)
  └── e2e_dev (registration Playwright suite vs deployed dev)
       └── prod_gate  ← promotion gate: dev must be green (no human approval)
            ├── deploy_functions_prod        → maple-and-spruce
            ├── publish_webflow_components   → Webflow library share
            └── deploy_vercel_prod           → maple-spruce on Vercel (after deploy_functions_prod)

  + deploy_firestore_indexes_dev   (independent → maple-and-spruce-dev)
  + deploy_firestore_indexes        (independent → maple-and-spruce, prod)
```

**Two gates**, both automatic:
1. **`e2e_dev`** must pass — the suite hits deployed dev callables + dev Firestore. Failures here mean prod stays on the previous deploy. `prod_gate` is *also* gated on `deploy_vercel_dev` succeeding, so a broken dev admin-app deploy blocks prod promotion too.
2. **`prod_gate`** is automatic — it passes as soon as the conditions above hold, and unlocks all three prod jobs. It used to pause on a `production` Environment with required reviewers; the click added delay without catching anything the dev E2E hadn't, so it was dropped (2026-09). **A merge to `main` that leaves dev green deploys to production.**

**Why `deploy_vercel_dev` runs every merge and isn't gated**: dev must *lead* prod — it's the known-good environment we check before promoting. `vercel.json` sets `git.deploymentEnabled.main = false`, which disables Vercel's native git auto-deploy for **every** project linked to this repo (prod *and* dev), so without this job the dev project's production domain (`business-dev.*`) silently freezes at the last pre-disable commit. It runs unconditionally (no affected gate) because web-only changes don't flip the functions `has_changes` flag.

**Why `deploy_vercel_prod` waits for `deploy_functions_prod`**: a new admin app often calls functions from the same merge. Deployed side by side, it could go live first, or stay live against old functions when their deploy failed. So it runs after the functions deploy, and only if that succeeded or was skipped (a web-app-only merge). The cost is that the admin app goes live later when functions change, by an hour or more on a full deploy. The other order still happens: new functions run behind the old admin app until its deploy finishes, so function changes must keep working with the previous version.

**Why Firestore indexes don't gate**: index additions are forward-compatible (queries work without them, just slower or with a "missing index" error). Index builds take minutes server-side after the deploy submits the spec, so gating E2E on index readiness would add a lot of wall-clock without catching anything new. The PR-time analyzer (`tools/check-firestore-indexes.ts`) enforces declaration; that's the load-bearing check.

**Indexes deploy to dev *and* prod**: there are two index-deploy jobs — `deploy_firestore_indexes_dev` (→ `maple-and-spruce-dev`) and `deploy_firestore_indexes` (→ prod). Both fire only when `firestore.indexes.json` changed in a merge the run covers (or on manual `workflow_dispatch`). Dev needs its own because the emulator doesn't enforce composite indexes, so a query missing a dev index passes every test and only fails against the live dev project. To backfill all declared indexes into a freshly-recreated dev project, run the workflow via `workflow_dispatch` (deploys regardless of file diff).

**Concurrency**: `concurrency.group: deploy-on-merge`, `cancel-in-progress: false`. Two back-to-back merges otherwise race on the shared dev project (B's dev deploy overwrites A's mid-E2E). Cancel-in-progress stays off so we never abort a deploy halfway.

**Auth**: Workload Identity Federation (keyless) for Firebase deploys.
- Dev: `github-deployer@maple-and-spruce-dev.iam.gserviceaccount.com`
- Prod: `github-deployer@maple-and-spruce.iam.gserviceaccount.com`

**Region**: All functions deploy to `us-east4` (Northern Virginia)

**Missing secrets**: `check_secrets` runs `tools/check-firebase-secrets.ts` for the codebases being deployed, and asks Secret Manager whether each declared secret exists and its latest version is enabled. These are the requests `firebase deploy` makes itself, as the same service account, and they never return a value. A missing prod secret fails the job and keeps `prod_gate` closed, so functions, the admin app and the Webflow components all stay on the previous version. No token, no permission or a network error only warns. To recover, set the secret and re-run the failed jobs.

**Vercel retries**: both Vercel deploys go through `tools/vercel-deploy.sh`, which tries up to 3 times, and only when every `Error:` line the CLI printed is a network failure (`fetch failed`, `ECONNRESET`, ...). Anything else fails on the first attempt.

### No GitHub Environment

`prod_gate` is a plain job: no `environment:`, no reviewers. Dev being green is the whole gate.

To bring an approval step back, add `environment: production` to `prod_gate` and configure the Environment with required reviewers. Two things to know: required reviewers are a **paid** feature on a private repo (the API rejects the rule with "Please ensure the billing plan supports the required reviewers protection rule"), and an `environment:` naming an Environment that has **no** protection rules auto-passes for any actor, which looks like a gate and isn't one.

### Required secrets

The Vercel jobs need these secrets (set once in repo settings → Secrets and variables → Actions):

- `VERCEL_TOKEN` — generated at <https://vercel.com/account/tokens>
- `VERCEL_ORG_ID` — from `.vercel/project.json` after `vercel link`
- `VERCEL_PROJECT_ID` — prod project (`maple-and-spruce-maple-spruce`), used by `deploy_vercel_prod`
- `VERCEL_PROJECT_ID_DEV` — dev project (`maple-and-spruce-dev`), used by `deploy_vercel_dev`. Same Vercel team, so `VERCEL_ORG_ID` and `VERCEL_TOKEN` are reused — only the project id differs.

Without `VERCEL_PROJECT_ID`, `deploy_vercel_prod` fails and prod Vercel stays on the previous deploy. Without `VERCEL_PROJECT_ID_DEV`, `deploy_vercel_dev` fails and `business-dev` stays stale (which now also blocks prod promotion, since `prod_gate` depends on it). Firebase deploys are unaffected either way.

### Required Firebase Hosting site

The harness deploys to a dedicated Hosting site `maple-spruce-registration-test` on the dev project. The workflow runs `firebase hosting:sites:create … || true` so it's idempotent — first deploy creates the site, subsequent deploys reuse it. The site URL `https://maple-spruce-registration-test.web.app` is hard-coded into `apps/registration-e2e/playwright.config.ts` (override with `HARNESS_BASE_URL` env if you need to redirect it).

### Codebases

Functions are split into 6 Firebase codebases to reduce cold start times (see ADR-026, ADR-031):

| Codebase | App Project | Entry Point |
|----------|-------------|-------------|
| `maple-core` | `apps/functions/` | `apps/functions/src/index.ts` |
| `maple-calendar` | `apps/functions-calendar/` | `apps/functions-calendar/src/index.ts` |
| `maple-square` | `apps/functions-square/` | `apps/functions-square/src/index.ts` |
| `maple-sync` | `apps/functions-sync/` | `apps/functions-sync/src/index.ts` |
| `maple-webhooks` | `apps/functions-webhooks/` | `apps/functions-webhooks/src/index.ts` |
| `maple-square-webhook` | `apps/functions-square-webhook/` | `apps/functions-square-webhook/src/index.ts` |

Adding a codebase means touching, at minimum: `firebase.json`, `function-codebases.json`
(`codebaseProjects` + a `functionToCodebase` entry keyed by **Nx project name**), the
artifact upload paths and the `^functions(-…)?$` affected-regex in
`firebase-functions-merge.yml`, and the build + emulator-env blocks in
`build-check.yml` and `tools/run-integration-tests.sh`. `tools/validate-function-tsconfigs.sh`
and `tools/check-callable-roles.ts` also carry hardcoded codebase lists.

### How CI determines what to deploy

0. **Scope**: `tools/deploy-scope.ts` (the `deploy_scope` job) lists every merge since the last run of this workflow that **fully succeeded**. Functions, the admin app, Webflow components, indexes, rules and hosting all work from that list, so a run that fails before production is picked up by the next one (#407). See "Which merges a run covers" below.
1. **Affected detection**: `nx show projects --affected` finds changed function libraries (`firebase-maple-functions-*`), one merge at a time, and the results are combined
   - **Env files**: `.env.dev` and `.env.prod` belong to no nx project, so nx never reports them. See "Which functions an env change deploys" below.
2. **Codebase mapping**: `function-codebases.json` maps each library to its codebase. Functions not in the mapping default to `maple-core`.
3. **Build**: Only affected codebases are built via `nx run {project}:build`
4. **Skip unchanged codebases**: `tools/unchanged-function-codebases.sh` rebuilds each affected codebase at the last commit whose merge run fully succeeded, and drops any codebase whose bundle is byte-identical (ignoring `*.d.ts` and the generated lockfile). It skips nothing if a deploy input outside the bundle changed (`.env.*`, `firebase.json`, `package.json`, the lockfile, the deploy workflow), if a run since the last green one deployed functions (to dev or prod) and then failed, or if anything about the comparison is in doubt. A manual `deploy_all` run bypasses it.
5. **Lockfile cleanup**: Nx-generated `pnpm-lock.yaml` files are deleted from `dist/` — they can miss aliased transitive deps (e.g. `square-legacy`). Firebase Cloud Build does a fresh `pnpm install` instead.
6. **Deploy matrix**: one entry per codebase, deployed one codebase at a time (`max-parallel: 1`), with `tools/deploy-functions-batched.sh` splitting each into batches of 30.

#### Which merges a run covers

- **Each merge is compared with its own parent**, not `base..HEAD` in one diff. If a merge deploys, fails and is reverted, the combined diff is empty while the failed code is still live.
- **"Last" green run means last started**, so re-running an old run counts as the rollback it is, and the next run ships everything after it again.
- **Everything is deployed** when the last green commit can't be found or isn't in the current commit's history (a rollback, or a manual run from a branch), or when a failed run since then deployed a commit older than the last green one.
- **A manual run without `deploy_all`** covers the same merges as a push would. Right after a green run that is none, so only indexes, rules and hosting deploy. Use `deploy_all` to force functions.

#### Which functions an env change deploys

`.env.dev` and `.env.prod` are copied into `dist/` at deploy time, so a new value only goes live when a function that reads it is deployed. For each merge that touched one of them, `tools/deploy-scope.ts` compares the keys before and after, finds the source files under `libs/` that name a changed key, and the workflow deploys every function nx says depends on those files.

- **The two files are independent.** `.env.dev` adds functions to the dev deploy only, and `.env.prod` to the prod deploy only.
- **How wide it goes depends on the key.** One read by a single function deploys that function. One read in a shared lib, such as `ALLOWED_ORIGINS`, deploys everything that uses the lib, which can be all of them.
- **Comment and blank-line edits deploy nothing**, and so does removing a key no code names any more.
- **All functions deploy** (to that file's project) when a set key isn't named by any function's code, when a codebase entry point names it, or when a line isn't `KEY=value`. So name keys literally in code: a name built at runtime (`${prefix}_URL`) can't be found.
- A `.env.prod`-only change still goes through the dev E2E and `prod_gate`, but dev can't test the new value.

**Daily drift check**: a failed run's changes ship with the *next* run, so if nothing else merges they wait. `deploy-drift.yml` runs `tools/deploy-scope.ts drift` every morning and fails when `main` is ahead of the last fully successful run and no deploy is running or queued. To clear it, fix or re-run the latest "Deploy on merge" run, or start one by hand.

#### Why unchanged codebases are skipped

Every function deploy makes a new Cloud Run revision, and Cloud Run boots one instance of each new revision at 2 vCPU (startup CPU boost) whether or not anything calls it: about 22 vCPU-seconds per function per project. That boot is what the "Cloud Run functions CPU (Request-based billing)" spike on merge days pays for. On 2026-10-09, 25 merges made 2,598 prod revisions and used 17.5 vCPU-hours, against about 1.1 on a day with no deploys. Dev doubled it.

43% of the revisions from 1 to 12 Oct (prod and dev alike) carried the same `firebase-functions-hash` label as the revision they replaced, so they redeployed identical code. nx marks every importer of a changed lib as affected, but each codebase is one bundle, and a type-only or UI-only change leaves it byte-identical. firebase-tools has its own skip for unchanged functions, but it never runs here: it only applies to functions **not** named by `--only` (`targetedByOnly` in `release/planner.js`), and CI always names them.

After rotating a secret, run the workflow by hand with `deploy_all`. A deploy pins the secret version it resolved, and this check can't see a new one.

## Functions Build Pattern

Each codebase app uses esbuild via `@nx/esbuild:esbuild`:
- `generatePackageJson: true` — Nx creates a `package.json` in `dist/` with only the deps that codebase needs
- `bundle: true` with `thirdParty: false` — code is bundled but npm dependencies are externalized for Firebase to install
- Each codebase's `tsconfig.app.json` must include paths to all function libraries it exports

### Validation

`./tools/validate-function-tsconfigs.sh` runs on every PR (`--fix` adds missing includes). It checks that:
- Every function exported from an entry point has its library in the codebase's `tsconfig.app.json`
- Every non-core function has a mapping in `function-codebases.json`

## Web App Deploy

**Previews (PRs)**: Vercel auto-deploys a preview from every PR. Unchanged by Phase 2.

**Production**: Auto-deploy-from-main is **disabled** in `vercel.json` (`git.deploymentEnabled.main = false`). Prod promotion happens from the merge workflow's `deploy_vercel_prod` job, gated on the dev E2E. See "Functions Deploy" above for the full chain.

- Vercel uses `corepack enable && pnpm install` for installation
- Prod app: `mapleandsprucefolkarts.com`

## Registration E2E

The same Playwright suite runs in two places, picked by `E2E_TARGET`:

| Target | When | Backend | Harness | Seeding |
|--------|------|---------|---------|---------|
| `emulator` (default) | PR-time (`build-check.yml` → `registration-e2e`) | local Firebase emulator | local Vite (`webServer` in playwright.config) | REST against the emulator |
| `dev` | Post-merge (`firebase-functions-merge.yml` → `e2e_dev`) | deployed `maple-and-spruce-dev` | deployed `maple-spruce-registration-test.web.app` | Admin SDK against dev Firestore (auth via WIF / GOOGLE_APPLICATION_CREDENTIALS) |

**Why both**: emulator catches arg-shape and render-contract bugs cheaply on every PR. The dev target catches the things emulator can't — missing Firestore composite indexes (the emulator doesn't enforce them), CORS / auth differences, callable cold-start behavior.

**Components**:
- `apps/registration-test-harness/` — Vite app, mounts `RegistrationWidget`. Build mode (`VITE_TARGET_ENV`) picks whether `firebase-init.ts` connects the emulator or hits the deployed dev project.
- `apps/registration-e2e/` — Playwright suite + `global-setup.ts` that branches on `E2E_TARGET` (REST seed for emulator, Admin SDK seed for dev). Same spec assertions run against either backend.
- `tools/run-registration-e2e.sh` — local runner for the emulator path; respects `EMULATOR_PORT_OFFSET` for parallel worktrees. Pass `--ui` or `--debug` for Playwright's interactive modes.

**Scope**: load → cost recalc on attendee add/remove → discount apply → invalid discount. **Stops before Square tokenization** — the "Register & Pay" button stays disabled until the Square Web Payments SDK marks the card form ready, which requires real Sandbox credentials.

**Why ALLOWED_ORIGINS gets extended**: the function CORS middleware returns 403 for unknown origins, which the Firebase SDK maps to `permission-denied`.
- Emulator mode (local + PR-time CI): the script/job appends `http://127.0.0.1:4173` to `ALLOWED_ORIGINS` in each codebase's `.env` before booting the emulator.
- Dev mode: `https://maple-spruce-registration-test.web.app` and `.firebaseapp.com` are baked into `.env.dev` so dev's deployed callables accept calls from the harness without per-run injection.

**Webflow side effects from dev seeding**: when `global-setup.ts` writes the seeded class to dev Firestore, the `syncClassToWebflow` trigger fires. Dev runs with `FirebaseProject.isDev = true`, which:
- Sets `is-dev-environment: true` on the resulting CMS item
- Sets `shouldPublish = false` — the item exists in the Webflow CMS but is **never published to the live site**

Since the seed uses deterministic IDs, repeated runs update the same CMS item rather than accumulating new ones.

## Webflow Public Pages E2E

`apps/webflow-public-e2e` is a **read-only** Playwright smoke suite against the published Webflow site itself (not the registration harness). It checks that the page-level redesign scripts on `/upcoming-classes` and the class template ran: list layout, filter chips, the "Open seats" toggle, CTAs to `#register`, the class-page hero/facts/phone bar, and that the registration widget mounts (waited for, never filled). Class URLs are discovered from the listing each run.

It runs from `.github/workflows/webflow-public-e2e.yml`: daily at 11:00 UTC against staging, and on `workflow_dispatch` against staging or prod. It is **not** a PR check, because Webflow publishes don't come from repo PRs. No secrets. Desktop Chrome and a 393×852 phone viewport.

The class-page redesign assertions skip on a site whose class page lacks `body.cpx` unless it is staging or `WEBFLOW_EXPECT_CLASS_REDESIGN=1` (the dispatch input `expect_class_redesign`), since the redesign is published to staging before prod. See the app README.

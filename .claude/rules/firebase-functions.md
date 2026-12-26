---
globs:
  - "libs/firebase/maple-functions/**"
  - "apps/functions/**"
  - "apps/functions-calendar/**"
  - "apps/functions-square/**"
  - "apps/functions-sync/**"
  - "apps/functions-webhooks/**"
  - "apps/functions-square-webhook/**"
  - "libs/firebase/database/**"
---

# Firebase Cloud Functions Rules

## Naming Convention (CRITICAL)

Cloud Function libraries **MUST** follow this naming pattern:
- Project name: `firebase-maple-functions-{function-name}`
- Location: `libs/firebase/maple-functions/{function-name}/`
- This naming is **REQUIRED** for CI/CD to detect and deploy the function
- Validate with: `npx nx show projects | grep firebase-maple-functions`

For the full creation procedure, use the `create-cloud-function` skill.

## Prefer a route on a domain router over a new function (ADR-029)

**Default to adding a route on an existing domain router, not a new function library.**

Every function library is a separate Cloud Run service. The gen-2 deploy write quota is
**60 per 60 seconds and cannot be increased**, so the function count sets a hard floor on how
long a full deploy takes — at 215 functions that floor is already ~4 minutes, and wide deploys
have been failing outright. See ADR-029 and epic #61.

CI enforces this as a ratchet (`build-check.yml` → `function-count` job):

```bash
npx tsx tools/check-function-count.ts        # fails if the count moved either way
npx tsx tools/check-function-count.ts --fix  # commit the new baseline
```

It counts what the codebase entry points export, because each export is one deployed function
(#89). It prints the number of libraries too, for information.

Going **down** fails too — that's deliberate. Consolidation only sticks if the win is committed
to `function-count-baseline.json`, otherwise a later PR silently reclaims the headroom.

A genuinely new function is still fine when it needs materially different runtime options
(`memory`, `timeoutSeconds`, `minInstances`, `secrets`) from everything in its domain — those are
properties of the function, not the route. Raise the baseline deliberately in that PR and say why.

**"Add a route" means a route on a router function — not a second export in someone else's
library.** The two look alike and are not: a router dispatches inside *one* deployed function,
while a second export is a second function that the deploy filter never names, so it silently
never ships. That misreading is how `chargeLessonsNow` was written into `run-lesson-billing`
and stayed undeployed (legacy #872). If the new endpoint is its own function, it is its own library
and its own line in the baseline. See "one library, one function" below.

### The library name IS the deploy filter — one library, one function

The merge deploy builds its `--only` filter from the **library directory name**, not
from what the library exports (`firebase-functions-merge.yml`):

```
firebase-maple-functions-get-artists  ->  functions:maple-core:getArtists
```

So a library deploys **exactly one** Cloud Function, and that function is named after the
library. That is a bijection or it is nothing, and it breaks in both directions.

**Export too few** and the filter names a function that does not exist, so firebase refuses
the *entire codebase batch*:

```
Error: No function matches the filter: maple-square:runLessonBilling
```

That is not a partial failure — legacy #835's `run-lesson-billing` exported
`runLessonBillingScheduled` instead, and took all 26 maple-square functions down with it.

**Export too many** and every *other* export sits outside the filter, so `firebase deploy`
leaves it alone: untouched if it already exists, and **never created if it does not**. It
does not fail and it does not warn. `chargeLessonsNow` (legacy #866) shipped inside
`run-lesson-billing` and never came into existence in prod — Pay ahead failed with
`functions/not-found` — and six admin `trigger*` twins were in the same state (legacy #872).
An export declared *inline* in an entry point (`healthCheck` was) has no library behind it
at all, so nothing can ever name it.

Nothing else catches any of these. They build, they typecheck, the tests pass — the
emulator loads the entry point wholesale, so every export exists there — and the
entry-point exports are perfectly valid TypeScript.

**A scheduled job's admin-callable twin gets its own library**, not a second export
alongside the schedule. It imports what it needs from its sibling:

```typescript
// libs/firebase/maple-functions/trigger-class-reminders/src/lib/trigger-class-reminders.ts
import { runSendClassReminders } from '@maple/firebase/maple-functions/send-class-reminders';
```

Both libraries deploy, and nx marks the trigger affected whenever the logic it imports
changes. It costs one entry in the function-count baseline, which is the honest price —
the twin *is* a Cloud Run service.

```bash
npx tsx tools/check-function-library-names.ts
npx tsx tools/check-function-library-names.ts --report   # every export + its library
```

CI runs this on every PR (`build-check.yml` → `callable-roles` job).

## Scheduled functions deploy to prod only

An `onSchedule` function is left out of the **dev** deploy, so dev has no Cloud Scheduler
jobs (each one bills whether or not it runs). `schedule` is a string, not a param, so this
cannot be done in code: the merge workflow's `dev_matrix` drops every library that
`tools/list-prod-only-functions.ts` reports, which is any library whose source imports the
scheduler provider. Nothing to register when adding one — it is prod-only automatically.

So every scheduled job needs a way to run it **by hand in dev**: an admin-callable twin in its
own library (see "one library, one function" above), or a `tools/` script for logic that has
no reason to be a callable (`tools/release-stale-registration-holds.ts`). Do not deploy a
schedule to dev to test it. The table of jobs and their dev paths is in
`docs/reference/deployed-functions.md` → "Scheduled functions are prod-only".

## Writing a domain router (ADR-029)

A router is one deployed function serving many routes. `Functions.router(name, routes)` takes the
same builder chain each endpoint already used, via `.asRoute()` instead of `.handle()`:

```typescript
export const artists = Functions.router('artists', {
  getArtists: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute<GetArtistsRequest, GetArtistsResponse>(async (data) => { ... }),
});
```

**A router the admin app calls takes a typed contract** instead of a name:
`Functions.router(artistsApi, { ... })`, with plain `.asRoute(handler)`. See "Typed API Contract" in
`docs/architecture/PATTERNS-AND-PRACTICES.md`. The form above is for routers only the website calls.

The route name is the **last path segment**, so `POST /artists/getArtists` runs the `getArtists`
route. An unknown segment is a 404 naming the route; the bare router URL is a 404 too.

**Spell the gate out on every route. Do not factor it into a helper.**
`tools/check-callable-roles.ts` reads the AST — it sees `Functions.endpoint.requiringRole(...)`
written literally, and cannot see through `const admin = () => Functions.endpoint.requiringRole(...)`.
A helper makes every route on the router read as *public* to the analyzer, and the tempting fix
(an allowlist entry) would then permit a route that really is ungated. Repetition is the price of
the gate being checkable; the analyzer reports per route (`artists/getArtist`), so a single missing
gate fails the build on its own name.

**The router answers CORS once, for all its routes.** `runRequestPipeline` deliberately does not
do CORS — the router wraps the whole dispatch in it, so a preflight is answered before any route
is resolved. Do not add CORS per route.

**Runtime options are per function, so co-located routes share them.** `memory`,
`timeoutSeconds`, `minInstances` and `secrets` belong to the router. Secrets are the union of every
route's, deduped by name — so a route that needs a secret grants the whole router access to it. A
route needing materially different limits stays its own library (see "one library, one function").

**Per-route observability is not free.** The function name no longer identifies the endpoint, so
the router logs `[<router>] <route>` on every call. Keep it.

**Clients use `httpsCallableFromURL`**, with the URL built by `routerCallableUrl(router, route)`
from `@maple/ts/firebase/firebase-config` — it handles the emulator host as well as prod. The
`{ data: ... }` envelope is unchanged, so hooks keep the same shape.

Old per-endpoint functions stay live until their call sites have moved, then get deleted by hand
(`firebase functions:delete`) and dropped from the count baseline — CI does not prune.

## Codebases

Functions are split into 6 Firebase codebases to reduce cold start times:

| Codebase | App Project | Heavy Deps | Entry Point |
|----------|-------------|------------|-------------|
| `maple-core` | `apps/functions/` | firebase-admin, vest | `apps/functions/src/index.ts` |
| `maple-calendar` | `apps/functions-calendar/` | ical-generator | `apps/functions-calendar/src/index.ts` |
| `maple-square` | `apps/functions-square/` | square SDK | `apps/functions-square/src/index.ts` |
| `maple-sync` | `apps/functions-sync/` | webflow-api | `apps/functions-sync/src/index.ts` |
| `maple-webhooks` | `apps/functions-webhooks/` | **none — keep it that way** | `apps/functions-webhooks/src/index.ts` |
| `maple-square-webhook` | `apps/functions-square-webhook/` | firebase-admin (repositories only) | `apps/functions-square-webhook/src/index.ts` |

When adding a new function, export it from the correct codebase's entry point and add a mapping in `function-codebases.json` if it's not in `maple-core`.

### Cold start is a per-codebase property (ADR-031)

A codebase is one bundle. Every function in it loads the whole entry point on
cold start, so **boot time is set by the heaviest sibling, not by the function
being called**. Measured against prod with invalid-signature / unauthenticated
probes, so no handler logic ran:

| Codebase | Bundle | Cold (steady state) | Warm |
|----------|--------|---------------------|------|
| `maple-core` | 489kb | ~6.1s | 1.0s |
| `maple-square` | 412kb | ~5.7s | 1.2s |
| `maple-sync` | 301kb | 6.3s (single sample) | 1.3s |
| `maple-square-webhook` | 141kb | ~3.4s | 1.0s |
| `maple-webhooks` | 90kb | ~2.6s | 0.8s |
| `maple-calendar` | 30kb | 3.2s (single sample) | 1.1s |

Steady-state figures are from paired sampling on 2026-08-09 — every function probed in the
same 30-minute window, three rounds, so regional load is held constant across bundles. The
two rows marked *single sample* are unpaired one-offs from 2026-08-07 and are less
trustworthy (see the traps below — `maple-calendar`'s 3.2s in particular sits below
`maple-square-webhook` despite a far smaller bundle, which paired sampling would likely
correct).

**Cold start is a distribution, not a number.** The same function, unchanged, measured
7.7s twice and then 3.4s twice; two functions in one bundle measured 7.5s and 12.0s.
Shrinking the bundle shifts the distribution down — it does not buy a guarantee.
Budget for the bad tail, not the median.

**Two traps that will hand you a wrong number.** Both produced wrong conclusions on
first measurement here, in opposite directions:

1. **Probing soon after a deploy includes a container image pull.** That is where the
   original "maple-core cold-starts in 14.4s" came from; steady state is ~6s. Wait for
   the revision to settle before believing a number.
2. **Repeated probing warms the regional image cache** even though instances still scale
   to zero, so numbers drift *downward* across a session. For a webhook genuinely called
   once a day, the pessimistic first-hit figure is the honest one to design against.

So: **never conclude from a single probe.** Pair the function under test against a
control in a different bundle, hit both in the same window, and repeat.

This matters for any endpoint an external platform calls with a fixed timeout:

- **Tally** hangs up at 10s and does **not** retry — a slow cold start is a
  permanently lost lead. This is what put `tallyLeadWebhook` in `maple-webhooks`.
- **Square** hangs up at 10s and *does* retry with backoff (see the 2026-05
  504 storm). `squareWebhook` sat in `maple-square`, and now has its own
  `maple-square-webhook` codebase: ~3.4s cold versus ~5.7s for the bundle it left,
  measured in the same window.

Both webhooks are in *separate* codebases on purpose. `squareWebhook` needs
`@maple/firebase/database`; sharing a bundle would push that weight onto
`tallyLeadWebhook`, which has no retry to fall back on.

`maple-webhooks` only pays off while it stays small. Adding a function there
that pulls firebase-admin repositories, the Square SDK, or webflow-api
re-inflates the bundle and silently reintroduces the outage for every other
webhook in it. If the new function's deps are heavier than
firebase-functions + crypto + vest, give it its own codebase.

### Bounding outbound calls on a webhook path

`fetch` has no default timeout. On a handler with a delivery budget, always
pass `AbortSignal.timeout(...)` — a hung upstream otherwise eats the whole
budget from a *warm* instance. See `GA4_TIMEOUT_MS` / `META_TIMEOUT_MS` in
`tally-lead-webhook.ts` and `MetaCapiConfig.timeoutMs`.

## No package.json in Libraries

Nx libraries under `libs/` should NOT have their own `package.json`:
- The root `package.json` and `tsconfig.base.json` handle all dependency management
- If `nx generate` auto-creates one, delete it
- esbuild bundles from source; no intermediate build step needed

## Deployment

- Region: `us-east4` (Northern Virginia)
- Deploy is automatic via CI/CD on merge to main
- Never run `firebase deploy` manually
- CI/CD reads `function-codebases.json` to map functions to codebases

## Functions Entry Points

Each codebase has its own entry point:
- Core CRUD/admin: `apps/functions/src/index.ts`
- Calendar ICS feeds: `apps/functions-calendar/src/index.ts`
- Square integration: `apps/functions-square/src/index.ts`
- Webflow sync: `apps/functions-sync/src/index.ts`
- Third-party webhooks (Tally): `apps/functions-webhooks/src/index.ts`
- Square webhook receiver: `apps/functions-square-webhook/src/index.ts`

## Runtime Options

Use `Functions.endpoint.withOptions()` for per-function runtime config:
```typescript
Functions.endpoint
  .withOptions({ concurrency: 80, memory: '512MiB' })
  .handle<Req, Res>(async (data) => { ... });
```

`minInstances` is the exception: only the `publicSite` router may set it, and CI enforces that
(`npx tsx tools/check-warm-instances.ts`, in the `callable-roles` job). See "Warmup" below.

### Global `maxInstances` cap (every function, every codebase)

`libs/firebase/functions/src/lib/global-runtime-options.ts` calls
`setGlobalOptions({ maxInstances: GLOBAL_MAX_INSTANCES })` (currently **1**). Each of the
6 entry points imports it on its **first line**, before any `export { … } from` re-export.

**Why:** unset `maxInstances` inherits the gen-2 backend default of **100**, and Cloud Run's
"Total CPU allocation, per project per region" quota reserves `maxInstances × cpu` per revision.
A deploy stacks the new revision's reservation on top of the old (until GC minutes later), and
firebase updates a whole codebase's functions concurrently — so a broad merge briefly reserves
`2 × maxInstances × cpu` for every function in the codebase at once. At the default 100 this failed
outright; even at 3 it intermittently tipped the region over on full-codebase redeploys (the
maple-sync deploy, most functions + deploys last). **1** keeps both the idle baseline and that
deploy-overlap spike minimal. `concurrency: 80` means one instance still serves 80 simultaneous
requests, so 1 is ample for this portal. Raising the (already large) region quota was the
alternative; capping lower is the more principled fix for a tiny app.

**Ordering contract:** `onRequest`/`onDocumentWritten`/`onSchedule` bake global options into
`__endpoint` at definition time, and re-exports evaluate before the entry-point body — so the
side-effect import must stay first. Don't move it below the re-exports or convert it to a
body-level call, or the cap silently reverts to the default 100. Per-function options (`withOptions({ maxInstances })`
or a trigger's own option object) still override the global upward when a function truly needs it.

## Warmup

Every function built through `Functions.endpoint.handle()` automatically accepts a warmup sentinel — clients can boot a cold instance ahead of a real call without the function author opting in.

The intercept lives in `functions.utility.ts` and short-circuits before auth, validator, role check, uniqueness checks, and the handler. CORS is still enforced.

**Client (from the Webflow widget or any callable consumer):**

```typescript
import { warmup } from '../lib/warmup';

// Fire-and-forget on widget mount for downstream calls the user will trigger soon
warmup(functions, 'createRegistration', 'createRegistrationCheckoutLink');
```

**When to warm**: downstream functions that aren't called on first paint — e.g. functions invoked after the user types in a form or clicks a button. For first-paint functions (called immediately on mount), warmup is too late: add the read as a route on the **`publicSite` router**, which is kept warm in prod.

**Don't give a function its own `minInstances: 1`.** An idle warm instance bills its CPU and memory all month — about $8 per 1 vCPU / 256MiB function. Five public reads each doing that were nearly the whole Cloud Run bill (~$40/month) until they moved onto `publicSite`, which keeps **one** instance warm for all of them. A public read the widgets need on mount goes there; a route on it must be safe for anyone to call, so writes stay with their domain.

**Don't**: schedule a recurring Cloud Scheduler ping to keep functions warm 24/7. That bills idle time when no users are visiting. Warmup should be driven by user presence on the page.

## App Check and request throttling on public callables (ADR-037)

A public callable that the Webflow widgets call opts in on the builder chain:

```typescript
export const createRegistration = Functions.endpoint
  .withAppCheck('monitor')
  .throttling('createRegistration', paymentThrottles('customerEmail'))
  .usingSecrets(...SQUARE_SECRET_NAMES)
  .handle<Req, Res>(async (data, context, secrets) => { ... });
```

- **App Check** verifies the `X-Firebase-AppCheck` header that `httpsCallable` sends once the
  widget has initialized App Check (`apps/webflow-components/src/firebase-init.ts`). Mode
  `monitor` logs `{"event":"app_check",…}` and never rejects. Mode `enforce` answers 401. The
  `APP_CHECK_MODE` value in `.env.dev` / `.env.prod` caps every endpoint's mode. Prod is
  `enforce` and dev is `monitor`. A new widget-facing endpoint should declare `enforce`, unless it
  is a fallback path that must work without a token (see `createRegistrationCheckoutLink`) or a
  sign-up form reached from social ads, where in-app browsers often cannot get one (see
  `addMusicTogetherInterest`). Those declare `monitor` and rely on throttling.
- **Throttling** answers 429 `RESOURCE_EXHAUSTED` before validation. Counters are in
  `requestThrottles`, keyed by `scope` + a hash of the value, so **`scope` must be unique per
  endpoint** (use the function name). Every access is a doc-id read, so no index is needed. It
  fails open if Firestore errors.
- Use the presets (`paymentThrottles`, `emailLinkThrottles`, `signupThrottles`, `codeLookupThrottles`) and the
  limits in `THROTTLE_LIMITS`; don't invent per-endpoint numbers.
- The IP rule counts the **right-most** `x-forwarded-for` entry (`extractTrustedClientIp`).
  `context.ip` stays the left-most entry and is for attribution only.
- Warmup is answered before both steps, so warmup pings neither need a token nor count.
- **On a router route** the chain is the same, ending in `.asRoute()`: the checks run in the
  pipeline every route shares, so `publicSite/lookupDiscount` declares them on its route. The
  router answers CORS once, and its allow-list already includes `X-Firebase-AppCheck`.
- Specs that hand-roll a `Functions.endpoint` mock need `withAppCheck` and `throttling` on it.

## Role Gating (callable-roles analyzer)

Every function exported from a codebase entry point **MUST** either declare a role (`.requiringRole([...])`, `createAdminFunction`, or `createRoleFunction`), be a Firestore/scheduled trigger, or be explicitly allowlisted as public/auth-only in `tools/check-callable-roles.ts`. This prevents a new callable shipping reachable without a role check (how the singular `getArtist`/`getStudent` were left auth-only until legacy #620). Scoped-roles matrix: epic #49; authoritative access table: `apps/functions-integration-tests-utility/src/role-matrix.spec.ts`.

```bash
npx tsx tools/check-callable-roles.ts            # exits non-zero on any un-gated, un-allowlisted callable
npx tsx tools/check-callable-roles.ts --report   # prints every function + its gate classification
```

CI runs this on every PR (`build-check.yml` → `callable-roles` job). To add an intentionally public or auth-only endpoint, add it to the matching allowlist in the analyzer **with a comment saying why** — that diff is the reviewable record.

## Input Validation

Cloud functions that mutate entities **MUST** validate input using the shared Vest suites from `@maple/ts/validation`. Suites are declared with the local `staticSuite` from `libs/ts/validation/src/lib/static-suite.ts` (never Vest's `create` or `runStatic`), so they're pure functions: no retained state across invocations, safe to call from warm cloud function containers without `.reset()`. Vest 6's `runStatic` is **not** isolated, because a focused `only(fields)` run reports stale errors from the previous call; see the comment in `static-suite.ts`.

**Create pattern** — validate the full payload:

```typescript
import { createAdminFunction, throwValidationError } from '@maple/firebase/functions';
import { classValidation } from '@maple/ts/validation';

export const createClass = createAdminFunction<Req, Res>(async (data) => {
  const result = classValidation(data);
  if (result.hasErrors()) {
    throwValidationError(result.getErrors());
  }
  // ...server-only validation (uniqueness, refs) and repository.create
});
```

**Update (partial) pattern** — validate only the changed fields, using the existing record for cross-field context. Gate on `hasErrors()` (not `!isValid()`) because `only()` makes per-field `isValid()` unreliable:

```typescript
import {
  createAdminFunction,
  throwInvalidArgument,
  throwNotFound,
  throwValidationError,
} from '@maple/firebase/functions';
import { classValidation } from '@maple/ts/validation';

export const updateClass = createAdminFunction<Req, Res>(async (data) => {
  if (!data.id) throwInvalidArgument('Class ID is required');

  const existing = await Repository.findById(data.id);
  if (!existing) throwNotFound('Class', data.id);

  const fields = Object.keys(data).filter((key) => key !== 'id');
  if (fields.length > 0) {
    const result = classValidation({ ...existing, ...data }, fields);
    if (result.hasErrors()) {
      throwValidationError(result.getErrors());
    }
  }
  // ...repository.update
});
```

**Error helpers** (`throwInvalidArgument`, `throwNotFound`, `throwValidationError`) live in `@maple/firebase/functions` (`errors.utility.ts`). They throw typed `HttpsError` codes — prefer them over bare `throw new Error(...)` so clients can discriminate failures.

**Validation must run BEFORE any external writes** (Square, Webflow, payments). Invalid data must never reach external APIs and fail halfway through.

## Repository Mappers Must Carry Every Entity Field

**A field added to a domain entity must also be read back in that entity's `docToX` mapper.**

Forgetting it is silent in every way that normally catches a mistake: it compiles (the
mapper builds an object literal and new fields are optional), unit tests pass (they
hand-build entities and never go through the mapper), and the value writes to Firestore
fine. It just never comes back — and the symptom shows up somewhere else entirely.

It shipped three times before the guard existed:

| PR | Field | Symptom |
|----|-------|---------|
| #81 | `Student.squareCustomerId` / `squareCardId` | every student read back as "no card", so the billing job skipped everyone |
| legacy #835 | `LessonBlock.onDate` | every one-off block read back as recurring |
| legacy #837 | `StudentLessonSchedule.intervalWeeks` | every biweekly student read back as weekly |

Each was found only by an emulator run.

```bash
npx tsx tools/check-repository-mappers.ts            # exits non-zero on a gap
npx tsx tools/check-repository-mappers.ts --report   # every mapper + its field counts
```

CI runs this on every PR (`build-check.yml` → `repository-mappers` job).

A field that genuinely should not be read back is declared on the line above the mapper,
**with a reason**:

```typescript
// mapper-field-check-ignore: derivedTotal -- computed on read, never stored
function docToThing(doc): Thing | undefined {
```

A mapper that spreads (`...data`) is skipped, since it maps everything by construction.

**The write side is not covered.** The analyzer checks reads only. A repository whose
`create` uses an explicit field list can still drop a field on the way in — that is what
`SyncConflict.variantId` was doing. When adding a field, check both directions.

## Firestore Composite Indexes

**Every `.where()` chain that requires a composite index MUST have a matching entry in `firestore.indexes.json` in the same PR that introduces it.** A 20-day production outage was caused by an undeclared agreementTemplates index in 2026-05; the CI guardrail below was added to prevent recurrence.

### When a composite index is required

Firestore auto-creates single-field indexes; everything below needs a composite index declared in `firestore.indexes.json`:

- Two or more `.where()` filters on **different fields** (any combination of `==`, `!=`, `<`, `>`, etc.)
- A `.where()` + a `.orderBy()` on a *different* field
- `array-contains` or `array-contains-any` combined with any other filter or orderBy

Indexes cover *fields*, not clauses. A two-sided range on one field
(`.where('scheduledAt', '>=', from).where('scheduledAt', '<=', to).orderBy('scheduledAt')`)
is still a single-field query — and declaring it anyway fails the deploy job outright with
`400, this index is not necessary, configure using single field index controls`, taking every
other index in the file down with it. Never hand-add a one-field entry to `firestore.indexes.json`.

### The Firestore emulator does NOT enforce composite indexes

Integration tests against the emulator will pass even when a query requires an index that isn't declared. A green test suite is **not** proof the query will run in prod. The only reliable verification is the analyzer (below) plus deploying to a real Firestore instance.

### Run the analyzer before committing

```bash
npx tsx tools/check-firestore-indexes.ts            # exits non-zero if any required index is undeclared
npx tsx tools/check-firestore-indexes.ts --verbose  # shows every query chain it found
```

The analyzer scans `libs/firebase/database/**/*.repository.ts`, `libs/firebase/maple-functions/**`, and `tools/`. When it finds an undeclared index, it emits the exact JSON object to paste into the `indexes` array of `firestore.indexes.json`. CI runs the same script on every PR (`build-check.yml` → `firestore-indexes` job).

### Adding a new query

1. Write the `.where()` / `.orderBy()` chain.
2. Run `npx tsx tools/check-firestore-indexes.ts`.
3. If it flags missing indexes, paste the emitted JSON object(s) into the `indexes` array in `firestore.indexes.json`.
4. Re-run the analyzer until it passes.
5. On merge to main, CI runs `firebase deploy --only firestore:indexes` automatically (see `firebase-functions-merge.yml` → `deploy_firestore_indexes` job, gated on the file actually changing). Each new composite index takes a few minutes to build; queries succeed once each one flips to `READY`.

### `firestore.indexes.json` is the source of truth — orphans warn, 409s retry

The merge-time deploy does NOT pass `--force`. Two behaviors to know about:

- New indexes from `firestore.indexes.json` are applied normally.
- Any index that exists in prod but isn't in the file (an "orphan") is **left untouched** and surfaced as a CI **warning** (not a hard fail) — orphans are unused, low-risk indexes, and blocking unrelated merges on pre-existing drift is friction. The real outage risk (a *missing* index) is caught at PR time by the analyzer, not here.
- A `409 "index already exists"` is **benign** and **auto-retried** (up to 12×) — it means the declared index is already present (a prior partial run, an auto-create-URL, or firebase-tools failing to match an index it just created). The job only fails if it's stuck on the *same* 409 twice (not converging) or hits a non-409 error. This mirrors the functions-deploy 409 retry from legacy #537.

Two ways to resolve an orphan (optional — it only warns):

1. **Add it to `firestore.indexes.json`** (preferred when the query is real and lives somewhere — even if outside the analyzer's scan, like a one-off console query or a script).
2. **Delete it** with gcloud (if it's stale and nothing queries it). There is no `firebase firestore:indexes:delete` command — use gcloud, targeting the index by ID:

   ```bash
   # list to find the ID
   gcloud firestore indexes composite list --project maple-and-spruce
   # delete by ID (add --account=<owner> if your active gcloud account lacks access)
   gcloud firestore indexes composite delete <INDEX_ID> --project maple-and-spruce
   ```

Common cause: clicking the auto-create-index URL in a Firestore error message creates an index in prod but not in the file — and Firestore may lay it out with a different `__name__` direction than the declaration, which is what triggers the benign 409 churn. After clicking such a URL, open a tiny PR adding the same index to `firestore.indexes.json`.

The analyzer prevents this gap for **code-derived** queries — it enforces "every required index is declared". It can't see queries that aren't in this repo. Those queries must either be reflected in the file or accepted as ephemeral (and re-added each time prod gets recreated).

### Request-forwarding callers and single-filter indexes

A Cloud Function pattern like:

```typescript
const invoices = await InvoiceRepository.findAll({
  studentId: data.studentId,
  status: data.status,
});
```

passes `data.studentId` / `data.status` — either of which can be `undefined` at runtime. The analyzer treats this as needing not just the all-filters index, but also a `studentId + orderBy` and a `status + orderBy` index, because requests can independently leave either filter unset. This is intentional defensive indexing; the cost is a few extra indexes per repository, the alternative is a hidden outage when a real request comes in with only one filter set.

### Opt-out

If the analyzer flags a query that genuinely doesn't need a declared index (rare — usually only for queries we accept will never run in prod), add this comment on the line immediately above the query:

```typescript
// firestore-index-analyzer-ignore: <reason>
let query = db.collection('foo').where(...)
```

Prefer declaring the index over ignoring; the cost of an unused index is small, the cost of a missing one is a production outage.

## Testing

**Unit tests**: Use `vi.mock()` to mock repositories and external services. See ADR-017 for patterns.

**Integration tests**: Test functions against real Firebase emulators (auth, firestore, functions, storage) with a mock HTTP server for Square/Webflow APIs. See ADR-027.

- Run locally: `./tools/run-integration-tests.sh` (all suites) or `./tools/run-integration-tests.sh square` (one suite)
- Test suites: `apps/functions-integration-tests-{artist,class,instructor,category,discount,calendar,registration,utility,square,lesson-inquiries}/`
- Mock servers: `libs/firebase/{square,webflow,etsy,ga4,meta-capi,tally}-test-mock-server/` — per-service mock HTTP servers intercepting calls via `SQUARE_BASE_URL` / `WEBFLOW_BASE_URL` / `ETSY_API_BASE` / `GA4_BASE_URL` / `META_CAPI_BASE_URL` / `TALLY_API_BASE_URL` env vars
- Test utilities: `libs/firebase/integration-test-utils/` (auth-helper, firestore-helper, http-client, fixtures)
- For verbose output on a failing suite: `npx vitest run --config apps/functions-integration-tests-<suite>/vitest.config.mts --reporter=verbose` (while emulators + mock server are running)

### Emulator environment setup

Firebase emulator requires ALL project-level `defineString`/`defineSecret` params in **every** codebase's `.env`, even if that codebase doesn't use them. Missing params cause a silent hang (stdin prompt) with no error message. The solution is to copy `.env.dev` to every codebase's dist dir, then append codebase-specific overrides. The script and CI workflow both do this automatically.

When adding a new `defineString`/`defineSecret` param, add it to `.env.dev` and it will propagate to all codebases.

### The emulator speaks gRPC; dev and prod speak REST

`database.config.ts` sets `preferRest: !useEmulator`. So **every integration and E2E suite runs on a
different transport from production**, and the two report the same Firestore failure differently:

| | gRPC (emulator) | REST (dev, prod) |
|---|---|---|
| `create()` onto an existing id | `code: 6` | `code: 409` + `status: 'ALREADY_EXISTS'` |

A guard that matches one shape is green in every suite and broken in prod. That is not hypothetical
— it shipped twice, in the same subsystem: the billing run aborted for every student (#100), then
`createStudentLessonSchedule` failed for unrelated students (#117).

**Do not try to fix this by running the suites on REST.** It was tried in #119 and cannot work as
things stand: the REST transport **authenticates even when `FIRESTORE_EMULATOR_HOST` is set**, where
gRPC short-circuits auth entirely. With no Application Default Credentials on the runner, every write
dies:

```
Could not refresh access token: A Not Found error was returned while attempting to retrieve an
access token for the Compute Engine built-in service account
```

Worse, it *appears* to work locally, because a developer logged in to gcloud has ADC — green on one
machine, 36 failures on the runner. `FIRESTORE_PREFER_REST=1` exists only for bisecting a
transport-specific failure on a machine that has credentials.

**So cover error-shape handling with unit tests, one per transport.** `utilities/already-exists.ts`
is the shared answer to "did this write lose to a document that is already there?" — use it rather
than matching a code inline, and its spec is the pattern for any other error the two transports
disagree about.

### A new secret needs a value in both projects before it merges

`defineSecret('X')` / `.usingSecrets('X')` passes every check here whether or not X is set, and then
`firebase deploy` refuses the whole codebase. So set it in dev **and** prod first:

```bash
firebase functions:secrets:set X --project maple-and-spruce-dev
firebase functions:secrets:set X --project maple-and-spruce
npx tsx tools/check-firebase-secrets.ts --list   # every declared secret, per codebase; no credentials
```

PRs only check that the names can be read from the source (a string literal, or an
`X_SECRET_NAMES = [...] as const`), since PR runs get no Google Cloud credentials. After merge, the
`check_secrets` job looks for each one and stops the promotion to prod if a prod secret is missing.
Set the secret, then "Re-run failed jobs" on that run.

### Firestore trigger feedback loops

Sync functions that write back to the document they're triggered on (e.g., storing `webflowItemId` after syncing to Webflow) must guard against re-triggering themselves:

```typescript
// Only write if the value actually changed — prevents trigger → write → trigger loop
if (result.webflowItemId && doc.webflowItemId !== result.webflowItemId) {
  await Repository.updateWebflowItemId(doc.id, result.webflowItemId);
}
```

This guard is required on `syncClassToWebflow`, `syncArtistToWebflow`, and `syncInstructorToWebflow`.

### Square idempotency key limits

Square refuses a key that is too long, and the limit differs by endpoint (checked against its API
reference on 2026-12-25):

| Endpoint | Max characters |
|---|---|
| payments, refunds, cards on file, cancel payment by key | **45** |
| catalog, inventory, gift cards, gift card activities, invoices, timecards | 128 |
| orders, pay order, payment links | 192 |
| customers, subscriptions | none documented |

A Firestore id is 20 characters and a Square payment id is about 28, so a key spelling out both never
fits in 45. Hash the parts (`fnv1a64Hex` in `@maple/ts/domain`, as `lessonChargeIdempotencyKey` does).
The mock enforces 45 on payments, refunds and cards, but only a test with **real-length ids** trips it:
`reg-1` and `pay-2` hid this twice.

### Mock server routes

Each external service has its own mock server library under `libs/firebase/{service}-test-mock-server/`. When adding a new endpoint, add a matching route to the appropriate server's `src/lib/routes/` directory. Current routes:

- **Square** (`libs/firebase/square-test-mock-server/`, port 9997): `POST /v2/orders`, `POST /v2/payments`, `GET /v2/payments/:id`, `POST /v2/refunds`, catalog CRUD, `POST /v2/catalog/images`, `POST /v2/inventory/changes/batch-create`
- **Webflow** (`libs/firebase/webflow-test-mock-server/`, port 9996): CMS item CRUD + publish on `/collections/:id/items`
- **Etsy** (`libs/firebase/etsy-test-mock-server/`, port 9998): listings, OAuth, mock images
- **Tally** (`libs/firebase/tally-test-mock-server/`, port 9993): `GET /forms/:formId/submissions` with pagination

**A mock is only worth having if it lies the way the real service does.** The
Tally mock emits question text under `title` and *never* `label`, because the
live API has no `label` key — reading it is what stored `contactName: "Unknown"`
on all 14 leads (legacy #816) while the unit tests stayed green on hand-written
fixtures. Capture a real response before writing a mock's fixtures; a mock built
from the docs will agree with whatever the code already assumes.

## CI/CD Notes

- CI deletes Nx-generated `pnpm-lock.yaml` files from `dist/` before upload. Nx's `generatePackageJson` creates subset lockfiles that miss aliased transitive deps (e.g. `square-legacy`). Removing them lets Firebase Cloud Build do a fresh `pnpm install` with proper resolution.
- **A deploy covers every merge since the last fully successful run**, not just the latest one (`tools/deploy-scope.ts`), so a failed run's changes ship with the next run. Don't scope a job by `HEAD~1`: use the `deploy_scope` outputs. `deploy-drift.yml` fails daily if `main` stays ahead of production.
- **A merge redeploys a codebase only if its bundle changed.** `tools/unchanged-function-codebases.sh` (in `prepare_and_build`) compares each affected codebase's build with the build at the last green merge, and drops identical ones from the matrix. Each needless redeploy boots a 2 vCPU revision of every function in it, and in Oct 2026 that was 43% of revisions and most of the merge-day Cloud Run CPU bill (see `docs/architecture/ci-cd.md`). Don't drop `--only` to get firebase's own hash skip back: a bare `firebase deploy --force` deploys every codebase and deletes any deployed function that is missing from source. To force a redeploy (e.g. after rotating a secret), run the workflow with `deploy_all`.
- Run `./tools/validate-function-tsconfigs.sh` to check that tsconfig includes and `function-codebases.json` mappings are consistent with entry point exports.
- Integration tests run in a separate CI job with Java 25 (required by Firestore emulator). The job builds all 4 codebases, copies `.env.dev` to each, starts per-service mock servers (Square, Webflow, Etsy), and runs `firebase emulators:exec`.
- **Suites are sharded by measured runtime, not by count** (`tools/ci-integration-suite-weights.json`, legacy #868). Every suite in a shard shares **one** emulator, so an overloaded shard starves it and the suite that happens to run *last* there starts failing with `The operation was aborted due to timeout` from google-gax — a green-looking test that never got a chance. Packing by count once put the four heaviest suites together (~333s) next to a shard doing ~159s. When you add a suite, it gets a default weight and packing degrades gracefully; measure it and add it to the weights file when it settles.

## After Changes

- Update `docs/reference/deployed-functions.md` when adding new functions
- Update `docs/reference/implementation-status.md` when completing features
- Update `function-codebases.json` if the function is not in `maple-core`
- Run `./tools/validate-function-tsconfigs.sh` to catch missing tsconfig includes or codebase mappings

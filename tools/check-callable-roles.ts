/**
 * Static analyzer: every deployed callable declares a role, or is explicitly
 * allowlisted as public / auth-only.
 *
 * Why this exists: the scoped-roles enforcement (epic #49) gates each Cloud
 * Function with `requiringRole(...)`. The failure mode it introduces is a NEW
 * callable that ships with no role check — silently reachable by anyone signed
 * in, or anyone at all. That's exactly how ~18 reads were left auth-only before
 * legacy #633 (getStudents, etc. — children's PII). A green test suite doesn't catch
 * it; review discipline is unreliable. This turns "did we protect the new
 * endpoint" into a failing check.
 *
 * Rule: for every function EXPORTED from a codebase entry point
 * (the four apps/functions... src/index.ts files), its definition must be one of:
 *   - role-gated: `requiringRole(...)`, `createAdminFunction`, `createRoleFunction`
 *       -> always allowed, no allowlist entry needed.
 *   - trigger: `onDocumentWritten` / `onSchedule` / ... (not client-callable)
 *       -> exempt (nothing to gate).
 *   - auth-only: `requiringAuth()` / `createAuthenticatedFunction`
 *       -> MUST be listed in ALLOWLIST.authOnly.
 *   - public: `createPublicFunction`, a raw `onRequest` (webhooks/feeds), or an
 *     ungated `Functions.endpoint...handle()`
 *       -> MUST be listed in ALLOWLIST.public.
 *
 * Adding a public/auth-only endpoint is then a deliberate, reviewable diff to
 * the allowlist below — not an invisible gap.
 *
 * Usage:
 *   npx tsx tools/check-callable-roles.ts            # exits 1 on any violation
 *   npx tsx tools/check-callable-roles.ts --report   # prints every function + classification
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';

const ROOT = path.resolve(__dirname, '..');
const REPORT = process.argv.includes('--report');

const ENTRY_POINTS = [
  'apps/functions/src/index.ts',
  'apps/functions-calendar/src/index.ts',
  'apps/functions-square/src/index.ts',
  'apps/functions-sync/src/index.ts',
  'apps/functions-webhooks/src/index.ts',
  'apps/functions-square-webhook/src/index.ts',
];

const MAPLE_FUNCTIONS_PREFIX = '@maple/firebase/maple-functions/';

// ---------------------------------------------------------------------------
// Allowlists — the ONLY functions permitted to be reachable without a role.
// Adding an entry here is a deliberate, reviewable decision.
// ---------------------------------------------------------------------------

/**
 * Public endpoints: no auth at all. Customer-facing checkout/lookup, token-based
 * flows, webhooks (signature-verified), calendar ICS feeds, and health.
 */
const PUBLIC_ALLOWLIST = new Set<string>([
  // Health / infra
  'healthCheck',
  // Public customer-facing reads (Webflow widgets), on one warm router. Every
  // route on `publicSite` must be safe for anyone to call: reads only.
  'publicSite/getPublicClass',
  'publicSite/getRequiredAgreementsForClass',
  'publicSite/calculateRegistrationCost',
  'publicSite/getRegistrationStatus',
  'publicSite/lookupDiscount',
  // The website's cancel page: finds a class registration only by its
  // confirmation number AND booking email, and returns the class name and
  // free cancellation date. App Check enforced, throttled per IP.
  'publicSite/lookupRegistrationForCancellation',
  // The printable card for a class seat given as a gift, opened from the buyer's
  // email. No login: the link carries a 192-bit secret stored on that one
  // registration. Returns names, the note and the class; no email or payment.
  // App Check monitor (the admin app has none), throttled per IP.
  'publicSite/getGiftSeat',
  'publicSite/getPublicMusicTogetherSection',
  'publicSite/getPublicMusicTogetherSections',
  'publicSite/getPublicMusicTogetherDemos',
  // The gift card buy page's amounts and class types (#309): read only.
  'publicSite/getGiftCardOptions',
  // Public customer-facing writes (checkout / interest / waitlist).
  // NOTE: cancelRegistration / cancelMusicTogetherRegistration are role-gated
  // (admin/clerk), NOT public — so they are intentionally absent here.
  'createRegistration',
  // Safari/ITP hosted-checkout fallback — same public self-service surface as
  // createRegistration (reserves a spot + returns a Square-hosted checkout URL).
  'createRegistrationCheckoutLink',
  // Gift card at class checkout (#301): reads the card the family typed from
  // Square and prices the class, so the checkout can show what it covers.
  // Charges nothing; App Check enforced and throttled per IP like a code lookup.
  'giftCards/previewGiftCardForClass',
  'createMusicTogetherRegistration',
  'addMusicTogetherInterest',
  'addMusicTogetherDemoRsvp',
  'addToClassWaitlist',
  // "Stop these emails" in the waitlist follow-up. Customers have no login; the
  // emailed link carries a 192-bit secret whose hash names one address, and all
  // it can do is stop emails to that address. App Check monitor (the page is on
  // the admin app, which has no App Check), throttled per IP.
  'classWaitlist/optOutOfWaitlistEmails',
  // The website's own email sign-up. Visitors have no login; all it can do is
  // add an address to the mailing list, and the answer never says whether it
  // was already there. App Check monitor (Facebook's and Instagram's browsers
  // often cannot get a token), throttled per IP and per address.
  'newsletter/joinNewsletter',
  // Subjects and public web links of newsletters sent to the whole list.
  'newsletter/getRecentNews',
  'addToMusicTogetherWaitlist',
  'craftClubSubscriptions/createCraftClubSubscription',
  'craftClubSubscriptions/cancelCraftClubSubscription',
  'craftClub/requestCraftClubAccess',
  'craftClub/checkCraftClubEligibility',
  // The Webflow gift card buy page (#300). A customer pays with their own card
  // and gets a Square gift card for that amount, so like createRegistration it
  // cannot require a login. Gated by App Check (enforce) and the payment
  // throttles; it only ever creates a card the caller paid for.
  'giftCards/purchaseGiftCard',
  // The printable gift certificate page a buyer opens from their gift card
  // email (#371). Buyers have no login: the emailed link carries a 192-bit
  // secret whose hash is on the card's record, and is the key. Returns that
  // one card only. App Check monitor (the page is on the admin app, which has
  // no App Check), throttled per IP like a code lookup.
  'giftCards/getPrintableGiftCard',
  // The /hours page, where staff type in their shifts. No login by design: each
  // call carries a 6-digit PIN, checked by `requirePin`, which locks after a few
  // wrong ones. They reach unapproved shifts only and never return pay; nothing
  // goes to Square until an admin approves it. App Check monitor (the page is
  // on the admin app, which has no App Check), throttled per IP.
  'workShifts/getMyWorkShifts',
  'workShifts/saveMyWorkShift',
  'workShifts/deleteMyWorkShift',
  // The website's cancel page (#130): a customer cancels their own class
  // registration and is refunded in full. Customers have no login; it needs
  // the confirmation number AND booking email, only before the free
  // cancellation date (checked on the server), and only ever returns money to
  // where it was paid from. One hold per registration and a stable Square key
  // stop a second refund. App Check enforced, payment throttles.
  'registrationPayments/cancelOwnRegistration',
  // The same page before #130, still sent by a widget not yet updated.
  // Customers have no login;
  // it needs the confirmation number AND booking email, only before the free
  // cancellation date, and only records a request and emails Katie. Nothing
  // is cancelled or refunded. App Check enforced, email-link throttles.
  'requestRegistrationCancellation',
  // Token-based (magic-link / session-token) flows — auth is the signed
  // token, not a Firebase session.
  'getAgreementForSigning',
  'submitSignedAgreement',
  'requestMusicTogetherManageLink',
  'startMusicTogetherManageSession',
  'updateMusicTogetherPaymentMethod',
  'craftClub/requestCraftClubManageLink',
  'craftClub/startCraftClubSession',
  'craftClubSubscriptions/updateCraftClubPaymentMethod',
  'craftClub/getCraftClubSubscription',
  // Webhooks (signature-verified inside the handler)
  'squareWebhook',
  'tallyLeadWebhook',
  // (Etsy OAuth callbacks etsyAuthUrl/etsyAuthCallback are admin-gated, not
  // public — they configure the shop's connection.)
  // Calendar ICS feeds (token- or public-by-design)
  'calendarEmbed',
  'calendarAdhocProxy',
  'calendarAllFeed',
  'calendarClassesFeed',
  'calendarEventsFeed',
  'calendarMusicFeed',
  'calendarMusicTogetherFeed',
  'calendarFamilyMusicTogetherFeed',
  'calendarHoursFeed',
  'calendarPrivateFeed',
  'classCatalogFeed',
]);

/**
 * Auth-only endpoints: require a signed-in user but intentionally NO role
 * (any authenticated user may call). Keep this list tiny.
 */
const AUTH_ONLY_ALLOWLIST = new Set<string>([
  // The client uses this to discover its own access before any role exists.
  'getMyRoles',
]);

// ---------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------

type Gate =
  | 'role'
  | 'auth'
  | 'public'
  | 'trigger'
  | 'raw-http'
  /** A domain router: no gate of its own, one per route (ADR-029). */
  | 'router'
  | 'unknown';

const ROLE_FACTORIES = new Set(['createAdminFunction', 'createRoleFunction']);
const AUTH_FACTORIES = new Set(['createAuthenticatedFunction']);
const PUBLIC_FACTORIES = new Set(['createPublicFunction']);
const TRIGGER_FACTORIES = new Set([
  'onDocumentWritten',
  'onDocumentCreated',
  'onDocumentUpdated',
  'onDocumentDeleted',
  'onSchedule',
  'onValueWritten',
]);

/**
 * Classify a function definition by walking its builder call-chain, ignoring
 * the handler-body argument (so a handler that merely mentions a token can't
 * skew the result).
 */
function classifyInitializer(expr: ts.Expression): Gate {
  const methods = new Set<string>();
  let base: string | undefined;

  let node: ts.Node = expr;
  // Unwrap parentheses / as-casts
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    node = node.expression;
  }

  // Walk down the callee chain collecting method names; stop at the base.
  for (;;) {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (ts.isIdentifier(callee)) {
        base = callee.text;
        break;
      }
      if (ts.isPropertyAccessExpression(callee)) {
        methods.add(callee.name.text);
        node = callee.expression;
        continue;
      }
      break;
    }
    if (ts.isPropertyAccessExpression(node)) {
      // e.g. `Functions.endpoint` with no trailing call
      if (ts.isIdentifier(node.expression)) {
        base = node.expression.text;
        break;
      }
      node = node.expression;
      continue;
    }
    if (ts.isIdentifier(node)) {
      base = node.text;
      break;
    }
    break;
  }

  if (base && ROLE_FACTORIES.has(base)) return 'role';
  if (base && AUTH_FACTORIES.has(base)) return 'auth';
  if (base && PUBLIC_FACTORIES.has(base)) return 'public';
  if (base && TRIGGER_FACTORIES.has(base)) return 'trigger';
  if (base === 'onRequest') return 'raw-http';

  // A domain router (ADR-029) has no gate of its own — each route carries one,
  // so it is classified by the weakest route. Handled by the caller, which has
  // the argument list; here we only need to say "ask about the routes".
  if (base === 'Functions' && methods.has('router')) return 'router';

  // Functions.endpoint fluent chain. `asRoute` is `handle`'s sibling: same
  // builder, same gate, it just hands the pieces to a router instead of
  // defining a function.
  if (methods.has('requiringRole')) return 'role';
  if (methods.has('requiringAuth')) return 'auth';
  if (base === 'Functions' || methods.has('handle') || methods.has('asRoute'))
    return 'public';

  return 'unknown';
}

/**
 * The gate on every route of a `Functions.router(name, { … })` call.
 *
 * A router's own export is ungated by construction, so classifying it alone
 * would report every router as public and invite an allowlist entry — which is
 * precisely how an ungated *route* would ship unnoticed. So we look inside.
 */
function classifyRouterRoutes(
  expr: ts.Expression
): Array<{ route: string; gate: Gate }> {
  let node: ts.Node = expr;
  while (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    node = node.expression;
  }
  if (!ts.isCallExpression(node)) return [];

  const routesArg = node.arguments.find((a) => ts.isObjectLiteralExpression(a));
  if (!routesArg || !ts.isObjectLiteralExpression(routesArg)) return [];

  const out: Array<{ route: string; gate: Gate }> = [];
  for (const prop of routesArg.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const route = prop.name.getText();
    out.push({ route, gate: classifyInitializer(prop.initializer) });
  }
  return out;
}

/** The gate on each route of the router exported as `name`. For the spec. */
export function routeGates(
  text: string,
  name: string
): Array<{ route: string; gate: Gate }> {
  const sf = ts.createSourceFile('f.ts', text, ts.ScriptTarget.Latest, true);
  const init = findExportedConstInitializer(sf, name);
  if (!init || classifyInitializer(init) !== 'router') return [];
  return classifyRouterRoutes(init);
}

// ---------------------------------------------------------------------------
// Source scanning
// ---------------------------------------------------------------------------

function parse(file: string): ts.SourceFile {
  const text = fs.readFileSync(file, 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/** Find `export const <name> = <init>` in a source file, return the initializer. */
function findExportedConstInitializer(
  sf: ts.SourceFile,
  name: string
): ts.Expression | undefined {
  let found: ts.Expression | undefined;
  const visit = (node: ts.Node): void => {
    if (found) return;
    if (
      ts.isVariableStatement(node) &&
      node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      for (const decl of node.declarationList.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          decl.name.text === name &&
          decl.initializer
        ) {
          found = decl.initializer;
          return;
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

/** Resolve a maple-functions slug to the gate of its exported `name`. */
type Classification = Gate | { gate: Gate; routes: Array<{ route: string; gate: Gate }> };

function classifyReexport(slug: string, name: string): Classification {
  const libDir = path.join(ROOT, 'libs/firebase/maple-functions', slug, 'src');
  if (!fs.existsSync(libDir)) return 'unknown';
  const files = walkTs(libDir).filter((f) => !/\.spec\.ts$/.test(f));
  for (const file of files) {
    const init = findExportedConstInitializer(parse(file), name);
    if (init) {
      const gate = classifyInitializer(init);
      return gate === 'router'
        ? { gate, routes: classifyRouterRoutes(init) }
        : gate;
    }
  }
  return 'unknown';
}

function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTs(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

interface FunctionInfo {
  name: string;
  gate: Gate;
  entry: string;
  /** Present when `gate === 'router'`: the gate on each of its routes. */
  routes?: Array<{ route: string; gate: Gate }>;
}

/** Collect every function exported from an entry point, with its gate. */
function collectFromEntry(entryRel: string): FunctionInfo[] {
  const entryFile = path.join(ROOT, entryRel);
  const sf = parse(entryFile);
  const out: FunctionInfo[] = [];

  const visit = (node: ts.Node): void => {
    // Re-export: `export { a, b } from '@maple/firebase/maple-functions/slug'`
    if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text.startsWith(MAPLE_FUNCTIONS_PREFIX) &&
      node.exportClause &&
      ts.isNamedExports(node.exportClause)
    ) {
      const slug = node.moduleSpecifier.text.slice(
        MAPLE_FUNCTIONS_PREFIX.length
      );
      for (const el of node.exportClause.elements) {
        const name = el.name.text;
        const c = classifyReexport(slug, name);
          out.push(
            typeof c === 'string'
              ? { name, gate: c, entry: entryRel }
              : { name, gate: c.gate, routes: c.routes, entry: entryRel }
          );
      }
    }
    // Inline: `export const name = <builder>(...)`
    if (
      ts.isVariableStatement(node) &&
      node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      for (const decl of node.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          out.push({
            name: decl.name.text,
            gate: classifyInitializer(decl.initializer),
            entry: entryRel,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  const all: FunctionInfo[] = [];
  for (const entry of ENTRY_POINTS) {
    all.push(...collectFromEntry(entry));
  }
  // Dedup by name (a function is exported once).
  const byName = new Map<string, FunctionInfo>();
  for (const fn of all) if (!byName.has(fn.name)) byName.set(fn.name, fn);
  const functions = [...byName.values()].sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  if (REPORT) {
    for (const fn of functions) {
      console.log(`${fn.gate.padEnd(9)} ${fn.name}`);
      for (const r of fn.routes ?? []) {
        console.log(`${''.padEnd(9)}   ${r.gate.padEnd(7)} ${fn.name}/${r.route}`);
      }
    }
    console.log(`\n${functions.length} functions across ${ENTRY_POINTS.length} codebases`);
  }

  const violations: string[] = [];
  const staleAllowlist: string[] = [];

  const seenPublic = new Set<string>();
  const seenAuth = new Set<string>();

  for (const fn of functions) {
    switch (fn.gate) {
      case 'role':
      case 'trigger':
        break; // always fine
      case 'router': {
        // The router itself is ungated by design; every route must not be.
        const routes = fn.routes ?? [];
        if (routes.length === 0) {
          violations.push(
            `  ${fn.name} — a router with no routes the analyzer could read`
          );
          break;
        }
        for (const r of routes) {
          if (r.gate === 'role' || r.gate === 'trigger') continue;
          const allowlisted = PUBLIC_ALLOWLIST.has(`${fn.name}/${r.route}`);
          if (r.gate === 'auth' && AUTH_ONLY_ALLOWLIST.has(`${fn.name}/${r.route}`)) {
            seenAuth.add(`${fn.name}/${r.route}`);
            continue;
          }
          if (allowlisted) {
            seenPublic.add(`${fn.name}/${r.route}`);
            continue;
          }
          violations.push(
            `  ${fn.name}/${r.route} — ${r.gate} (no role check) on a router route; gate the route or allowlist "${fn.name}/${r.route}"`
          );
        }
        break;
      }
      case 'auth':
        if (!AUTH_ONLY_ALLOWLIST.has(fn.name)) {
          violations.push(
            `  ${fn.name} — auth-only (requiringAuth / createAuthenticatedFunction) but not in AUTH_ONLY_ALLOWLIST`
          );
        } else seenAuth.add(fn.name);
        break;
      case 'public':
      case 'raw-http':
        if (!PUBLIC_ALLOWLIST.has(fn.name)) {
          violations.push(
            `  ${fn.name} — ${fn.gate} (no role check) but not in PUBLIC_ALLOWLIST`
          );
        } else seenPublic.add(fn.name);
        break;
      case 'unknown':
        violations.push(
          `  ${fn.name} — could not classify its gate; declare a role or add to an allowlist`
        );
        break;
    }
  }

  // Flag allowlist entries that no longer correspond to a public/auth function
  // (renamed/removed) so the lists don't rot.
  for (const name of PUBLIC_ALLOWLIST) {
    if (!seenPublic.has(name)) staleAllowlist.push(`  PUBLIC_ALLOWLIST: ${name}`);
  }
  for (const name of AUTH_ONLY_ALLOWLIST) {
    if (!seenAuth.has(name)) staleAllowlist.push(`  AUTH_ONLY_ALLOWLIST: ${name}`);
  }

  if (violations.length > 0) {
    console.error(
      `\n✖ ${violations.length} callable(s) reachable without a declared role and not allowlisted:\n`
    );
    console.error(violations.join('\n'));
    console.error(
      `\nFix: gate the function with .requiringRole([...]) (or createAdminFunction/createRoleFunction),\n` +
        `or — if it is intentionally public / auth-only — add it to the matching allowlist in\n` +
        `tools/check-callable-roles.ts with a comment saying why.`
    );
    if (staleAllowlist.length > 0) {
      console.error(`\nAlso, stale allowlist entries (no matching function):`);
      console.error(staleAllowlist.join('\n'));
    }
    process.exit(1);
  }

  if (staleAllowlist.length > 0) {
    // Stale entries are a warning, not a hard fail — a removed function
    // shouldn't block an unrelated PR, but surface it so the list stays clean.
    console.warn(
      `⚠ ${staleAllowlist.length} allowlist entr(y/ies) no longer match a function (rename/remove?):`
    );
    console.warn(staleAllowlist.join('\n'));
  }

  console.log(
    `✓ All ${functions.length} exported functions are role-gated, triggers, or explicitly allowlisted.`
  );
}

if (require.main === module) main();

# Agent Rules for Maple & Spruce

> Project context for AI assistants working on this codebase. Keep under 150 lines.

---

## Directives

1. **NEVER read, access, or display secrets or credentials** -- PRIME DIRECTIVE. Never read `.secret.local`, `.env` files with tokens, or display API keys. Warn the user to rotate if seen accidentally.
2. **NEVER write real customer data anywhere** -- Names, emails, phone numbers and addresses of students, parents and leads (including **children**) never go into code, tests, fixtures, stories, commit messages, PR descriptions, issue bodies or docs. Describe the shape ("a child's card is in a parent's name") or use a document id. Staff (Katie, Nathan) are fine to name. Reading production is fine; repeating it is not. See `.claude/rules/customer-privacy.md`.
3. **Keep documentation current** -- Follow the self-updating doc workflow in .claude/CLAUDE.md and the `session-management` skill.
4. **Read before acting** -- Start sessions by reading AGENTS.md, .claude/CLAUDE.md, and `docs/sessions/SESSION.md`.
5. **Check GitHub issues** -- Run `gh issue list` for current work. Issues are the source of truth.
6. **Use feature branches** -- Never commit directly to main. Local `main`/worktrees can lag `origin/main`; `git fetch` and branch/verify off `origin/main`, and instruct spawned subagents to do the same. See `git-workflow` skill.
7. **Always write tests** -- Unit tests for new functions/utilities. Run `pnpm test` before PRs. Use `vi.mock()` for Cloud Functions (ADR-017). Aim for **~85% coverage on new code** — the 80% CI threshold is a floor, not a target. See `docs/reference/code-standards.md` for per-file-type guidance.
8. **Use GitHub issues for tracking** -- Reference issues in PRs (`Closes #XX`).
9. **Never deploy manually** -- CI/CD deploys on merge to main. Claude writes code and creates PRs. Merging is shipping: an agent working the backlog on its own merges only through `tools/agent-merge.sh`, and only `lane:invisible` or `lane:dark` work (`docs/process/pipeline.md`).
10. **No package.json in libs** -- Root `package.json` and `tsconfig.base.json` manage all dependencies.
11. **Function naming convention** -- `firebase-maple-functions-{name}`. See `create-cloud-function` skill.
12. **gcloud commands OK** -- Run gcloud after user logs in via `gcloud auth login`.
13. **Firebase/gcloud CLI account** -- This repo (and all `maple-and-spruce-*` worktrees) uses account `katie@mapleandsprucefolkarts.com`; Mountain SOL uses a different account. Firebase: `katie@` is the **global default** (covers all worktrees) — never `firebase login:use` from outside a repo. gcloud: use the **`maple`** named config (`export CLOUDSDK_ACTIVE_CONFIG_NAME=maple`). See `docs/guides/environment-setup.md` → "Firebase CLI Multi-Account" / "gcloud CLI Multi-Account".

---

## Project Overview

**Maple & Spruce** is a folk arts collective platform in Morgantown, WV offering:
- Handmade goods from local artists (consignment model)
- Workshops and craft classes
- Music lessons (Suzuki method)

**Current State**: Selling on Etsy. Building public website on Webflow.
**Current Phase**: Phase 4 Complete -- Music Lessons (All sub-issues done)

## Phased Roadmap

| Phase | Focus | Status |
|-------|-------|--------|
| 1 | Admin Foundation & Artist Platform | Complete |
| 2 | Public Website (Webflow Integration) | Complete |
| 3 | Classes & Workshops (3a/3b/3c) | Complete |
| 4 | Music Lessons | Complete |
| 5 | Store Opening & Sales Tracking | Next |

**Deferred** (Phase 5): #5 Sales tracking, legacy #6 Payout reports

## Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | Next.js 15 + React 19 |
| UI | MUI (Material Design) |
| Database | Firebase Firestore |
| Auth | Firebase Authentication |
| Backend | Firebase Cloud Functions (us-east4) |
| Payments | Square |
| Monorepo | Nx |

## Quick Commands

```bash
pnpm dev              # Web app (Next.js) on :3000
pnpm dev:functions    # Functions emulator on :5001
pnpm storybook        # Storybook on :6006
pnpm test             # Unit tests
pnpm lint             # Oxlint, errors and warnings (ADR-040)
```

For integration tests, worktree port isolation, and emulator troubleshooting see the `local-development` skill.

## Key Patterns

- **Repository Pattern** -- All Firestore via repositories, never raw `getDocs`
- **Library-per-Function** -- Each Cloud Function in its own Nx library
- **Vest Validation** -- Declarative form validation suites in `libs/ts/validation/`
- **RequestState\<T\>** -- Discriminated unions for async state, no boolean `isLoading`
- **Preact Signals** -- Form state management (ADR-015)
- **Function Builder** -- Consistent Cloud Function structure via `@maple/firebase/functions`

## Reference Repository

Mountain Sol Platform: https://github.com/MountainSOLSchool/platform
Local: `/Users/$USER/GitHub/platform`

## Documentation Map

| Document | Purpose |
|----------|---------|
| `docs/sessions/SESSION.md` | **Read first** -- Current work status |
| `docs/reference/REQUIREMENTS.md` | Business requirements & roadmap |
| `docs/reference/implementation-status.md` | Feature tracking |
| `docs/reference/deployed-functions.md` | All deployed Cloud Functions |
| `docs/reference/webflow-design-system.md` | Webflow design tokens, styles, variable IDs |
| `docs/design/` | Approved page design prototypes (e.g. /upcoming-classes redesign) |
| `docs/reference/code-standards.md` | Naming, TypeScript, patterns |
| `docs/architecture/DECISIONS.md` | Architecture Decision Records |
| `docs/architecture/PATTERNS-AND-PRACTICES.md` | Code patterns & examples |
| `docs/architecture/SOL-PATTERNS-REFERENCE.md` | Mountain Sol reference patterns |
| `docs/architecture/ci-cd.md` | CI/CD pipeline details |
| `docs/guides/environment-setup.md` | Secrets, env detection, webhooks |
| `docs/guides/worktree-setup.md` | Running in a git worktree w/ port-isolated emulators |
| `docs/reference/BACKLOG.md` | Future feature ideas |
| `docs/process/pipeline.md` | Backlog pipeline: lanes, scoring, what agents may merge alone |

## Skills (`.claude/skills/`)

| Skill | Use when |
|-------|----------|
| `create-cloud-function` | Adding a new Firebase Cloud Function |
| `git-workflow` | Creating branches, commits, or PRs |
| `local-development` | Running locally, troubleshooting emulators |
| `session-management` | Updating docs, managing sessions |

## Brand Colors

### Admin App (MUI Theme)

| Name | Hex | Usage |
|------|-----|-------|
| Cream | `#D5D6C8` | Backgrounds |
| Dark Brown | `#4A3728` | Headings |
| Sage Green | `#6B7B5E` | Primary/buttons |
| Warm Gray | `#7A7A6E` | Body text |

Always use MUI theme tokens, not hardcoded hex values.

### Public Website (Webflow) -- Source of Truth

The Webflow site defines the brand's visual identity. The admin app MUI
theme will be updated to align with Webflow's palette (see #10).

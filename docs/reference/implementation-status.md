# Implementation Status

> Update this document as features are built. Mark features "In progress" or "Complete".

---

## Infrastructure

| Feature | Status | Location |
|---------|--------|----------|
| Firebase client SDK | Complete | `libs/ts/firebase/firebase-config/` |
| Firebase admin SDK | Complete | `libs/firebase/database/` |
| MUI theme | Complete | `libs/react/theme/` |
| React UI components | Complete | `libs/react/ui/` (ImageUpload, DeleteConfirmDialog) |
| React auth library | Complete | `libs/react/auth/` (AuthGuard, RoleGuard, RolesProvider, UserMenu, useAuth, useMyRoles) |
| React layout library | Complete | `libs/react/layout/` (AppShell) |
| React data hooks | Complete | `libs/react/data/` (useProducts, useArtists, useCategories); moving to TanStack Query (#411) |
| Domain types library | Complete | `libs/ts/domain/` |
| Validation library | Complete | `libs/ts/validation/` |
| API types library | Complete | `libs/ts/firebase/api-types/` |
| Functions core library | Complete | `libs/firebase/functions/` |
| Functions app | Complete | `apps/functions/` |
| Authentication | Complete | `libs/react/auth/` (re-exported via app barrel) |
| Admin authorization (UI) | Complete | `RoleGuard` + `RolesProvider` + `getMyRoles` Cloud Function (the binary `AdminGuard` / `checkAdminStatus` were retired in #65) |
| Scoped roles framework (PR 1 of epic #49) | Complete | `Role` enum (admin, mt-teacher, clerk, lesson-teacher) + `userRoles/{uid}` + any-of `requiringRole([...])` + `getMyRoles`/`grantRole`/`revokeRole`; behavior-neutral — client plumbing legacy #614, re-scoping legacy #615 |
| Scoped roles client plumbing (PR 2 of epic #49) | Complete | `RolesProvider`/`useRoles`/`RoleGuard` (ADR-028), role-filtered nav (`nav-groups.tsx`), `/users` scoped-role toggles, `listUsers` roles join — enforcement re-scoping is legacy #615 |
| Scoped roles enforcement (PR 3 of epic #49) | Complete | 46 fns re-scoped to role sets (MT→mt-teacher, store/registrations→clerk, lesson reads→lesson-teacher, calendar→all staff); auth-only reads tightened; `PathRoleGuard` route gating; role-gated dashboard; matrix integration spec (`role-matrix.spec.ts`). Phase 2 ownership = #616, analyzer = #620 |
| Callable-role analyzer (legacy #620) | Complete | `tools/check-callable-roles.ts` + `callable-roles` CI job; every exported callable must be role-gated / trigger / allowlisted. Caught + fixed leftover auth-only `getArtist`/`getStudent` |
| App Check + request throttling on public callables (ADR-037) | Complete (enforced in prod) | `.withAppCheck()` / `.throttling()` on `Functions.endpoint`; `requestThrottles` counters; widget App Check via reCAPTCHA Enterprise in `apps/webflow-components/src/firebase-init.ts`. `createRegistrationCheckoutLink` stays in monitor as the hosted-checkout fallback. The class widget checks for a token on open and leads with the hosted checkout without one; the reCAPTCHA wait is capped so a blocked script cannot hang callables (2026-12) |
| Lesson-teacher manage-own (phase 2 of epic #49, legacy #616) | Complete | `Instructor.uid` link + `InstructorRepository.findByUid`; `assertCanManageLesson` ownership helper; create/update/delete-lesson + create-lesson-series re-scoped to `[Admin, LessonTeacher]` with ownership checks; permission-denied→403; instructor-form "Portal login" picker |
| Portal role-scoping E2E (legacy #625) | Complete | First browser-level e2e (`apps/maple-spruce-e2e`): seeds admin + mt-teacher, signs in via login UI, asserts role-filtered nav + `/users` gate. `connectAuthEmulator` opt-in wiring; `tools/run-portal-e2e.sh` + `portal-e2e` CI job |
| Lesson-teacher student + calendar scoping (epic #49) | Complete | `getStudents` reads-own (filter by `primaryTeacherId`); `getStudent`/create/update/delete-student → `[Admin, LessonTeacher]` + ownership; calendar events: lesson-teacher dropped from update/delete + create requires a `room` (book-room only) + Events nav hidden. `instructorScopeForUser`/`assertCanManageStudent`/`assertOwnsAsInstructor` helpers |
| Navigation (responsive) | Complete | `libs/react/layout/` (re-exported via app barrel). Square-style areas: accordion, page search (⌘K), pinned Create menu with `?new=1` create intents; flat list for roles with ≤10 pages |
| Storybook | Complete | `apps/maple-spruce/.storybook/` |
| Component stories | Complete | `apps/maple-spruce/src/components/**/*.stories.tsx`, `libs/react/*/src/**/*.stories.tsx` |
| Chromatic CI | Removed (2026-09) | Snapshot quota kept running out; Storybook play tests cover it |
| Unit testing (Vitest) | Complete | `libs/ts/validation/`, `libs/ts/domain/` |
| Unit tests in CI | Complete | `.github/workflows/build-check.yml` |
| Signals state management | Complete | `libs/react/signals/` (see ADR-015) |
| Sync conflict detection | Complete | `libs/firebase/maple-functions/sync-conflicts/`, UI at `/sync-conflicts` |

## Phase 1 Features (COMPLETE)

| Feature | Status | Issue | Location |
|---------|--------|-------|----------|
| Artist CRUD | Complete | legacy #2 | `libs/firebase/maple-functions/get-artists/`, etc. |
| Square integration | Complete | legacy #69 | `libs/firebase/square/` |
| Product management | Complete | legacy #3 | `libs/firebase/maple-functions/products/` (router); Square-backed writes in `create-product/`, `update-product/` |
| Category management | Complete | - | `libs/firebase/maple-functions/products/` (router) |
| Inventory pipeline: drafts out of Square, Make sellable, Etsy decision, listing mode, readiness checklist | In progress | #380 (epic #379) | `libs/ts/domain/src/lib/product-readiness.ts`; `productCatalog/makeProductSellable` |
| Register codes: artist letter, 3-character codes as Square SKUs, bulk assign, code checklist for hand-written dot stickers | In progress | #381 (epic #379) | `libs/ts/domain/src/lib/register-code.ts`; `productCatalog/assignRegisterCodes`; `/inventory/codes` |
| Bulk import from the walkthrough CSV: preview, drafts only, re-import dedupe, split, bulk make-sellable | In progress | #382 (epic #379) | `libs/ts/domain/src/lib/inventory-import.ts`, `product-split.ts`; `products/importProducts`, `products/splitProduct`, `productCatalog/makeProductsSellable`; `/inventory/import` |
| Inventory pipeline view: stage tabs with counts, Next step column (what a draft needs, Etsy decision, checklist progress), Push to Etsy gated on the checklist | In progress | #383 (epic #379) | `libs/ts/domain/src/lib/product-pipeline.ts`; `products/listEtsyTemplates`; `pushProductToEtsy` refuses an incomplete checklist |
| Service checkout items (lessons) are not shop stock: sync skips Square services, `Product.kind`, table action, kept out of codes/checklist/make sellable | In progress | #388 (epic #379) | `isShopStock`, `isSquareServiceProductType` in `libs/ts/domain/src/lib/product.ts`; `processCatalogSyncRequest` |
| Artists with incomplete details: email and commission split optional (a draft needs the split before it can be sold); bulk sell allowed 9 minutes and reloads after an error | In progress | epic #379 | `getSellableGaps` split check; `artistValidation`; `productCatalog` router `timeoutSeconds: 540` |
| Product photos: an identification photo (portal, Square register tile, allowed on drafts) apart from listing photos (Etsy, later the website); walkthrough crops matched to imported products in bulk | In progress | epic #379 | `libs/ts/domain/src/lib/product-photos.ts`, `walkthrough-photos.ts`; `productCatalog/uploadProductPhoto`, `removeProductPhoto`; `/inventory/photos` |
| Etsy ↔ Square ↔ admin quantity sync: shop sale lowers the Etsy listing (any variant), Etsy sale lowers Square, scheduled order poll, sold out → listing inactive | In progress | epic #379 | `syncProductInventoryToEtsy`, `syncEtsySaleToSquare`, `pollEtsyOrdersScheduled`; `squareWebhook` matches `squareVariationIds` |

## Phase 2 Features (COMPLETE)

| Feature | Status | Issue | Location |
|---------|--------|-------|----------|
| Public Artist API | Removed | legacy #93 | Superseded by `syncArtistToWebflow` push to Webflow CMS |
| Webflow integration | Complete | legacy #93 | `libs/firebase/webflow/`, `syncArtistToWebflow` |
| Sync Conflict Resolution | Complete | legacy #28 | `/sync-conflicts` page, 4 Cloud Functions |
| Artist showcase | Complete | legacy #93 | Webflow CMS sync working |

## Phase 3 Features (COMPLETE)

| Feature | Status | Issue | Location |
|---------|--------|-------|----------|
| **Phase 3a: Backend** | | | |
| Payee interface | Complete | legacy #9 | `libs/ts/domain/src/lib/payee.ts` |
| Instructor domain types | Complete | legacy #9 | `libs/ts/domain/src/lib/instructor.ts` |
| Class domain types | Complete | legacy #9 | `libs/ts/domain/src/lib/class.ts` |
| ClassCategory types | Complete | legacy #9 | `libs/ts/domain/src/lib/class-category.ts` |
| Registration placeholder | Complete | legacy #9 | `libs/ts/domain/src/lib/registration.ts` |
| Instructor validation | Complete | legacy #9 | `libs/ts/validation/src/lib/instructor.validation.ts` |
| Class validation | Complete | legacy #9 | `libs/ts/validation/src/lib/class.validation.ts` |
| InstructorRepository | Complete | legacy #9 | `libs/firebase/database/src/lib/instructor.repository.ts` |
| ClassRepository | Complete | legacy #9 | `libs/firebase/database/src/lib/class.repository.ts` |
| ClassCategoryRepository | Complete | legacy #9 | `libs/firebase/database/src/lib/class-category.repository.ts` |
| Instructor Cloud Functions | Complete | legacy #9, #64 | `instructors` domain router (`libs/firebase/maple-functions/instructors/`), six routes replacing six functions |
| Class Cloud Functions (7) | Complete | legacy #9 | `libs/firebase/maple-functions/get-classes/`, etc. |
| ClassCategory Cloud Functions (1) | Complete | legacy #9 | `libs/firebase/maple-functions/get-class-categories/` |
| **Phase 3b: Admin UI** | | | |
| Instructor components | Complete | legacy #9 | `libs/react/instructors/` |
| Class components | Complete | legacy #9 | `libs/react/classes/` |
| Instructors page | Complete | legacy #9 | `/instructors` admin page |
| Contract instructor readiness | Complete | — | `Instructor.isContractor` + `readiness` (agreement signed, background check cleared, payment setup via Square Payroll or W-9), dates as `YYYY-MM-DD`; "ready" derived by `instructorReadiness()`, never stored. Admin-only: stripped from `getInstructor(s)` for non-admins, never in `toPublicInstructor`/Webflow. Form section, list "Not ready" chip, class-form warning (warns, never blocks), `instructor-not-ready` Home inbox row (`lessons/getInbox`, admin-only) while their next class is within 14 days, urgent inside 7, linking to `/instructors?edit=<id>`. No insurance tracking (venue-carried coverage) |
| Pay rate as a readiness item, and readiness on class payouts | Complete | #246 | A contractor isn't ready until a pay rate is set (any type, positive amount): without one nothing can be worked out to pay. Derived from `payRate`/`payRateType` by `instructorReadiness()`, shown in the form's "Cleared to teach" section, the list chip, the class-form warning and the Home inbox row. The class-payouts preview card shows a "Not cleared" chip listing what's missing (warning only; Generate is unaffected), and leaves the pay rate to the existing "Rate not set" chip, which also covers a rate that isn't a percentage |
| Contractor agreement sent from the instructor page | Complete | — | "Cleared to teach" sends the agreement to sign online (`AgreementRequest.instructorId`) and shows not sent / sent / expired / signed. Signing records `readiness.contractorAgreement` (studio-local day, `Signed online, agreement <id>`) in `submitSignedAgreement`, keeping other items and never overwriting a recorded date. The live template is "Class Instructor Agreement (1099)" (Agreements, manual-only) |
| Agreement checkbox statements and per-instructor pay terms | Complete | n/a | `AgreementSection.acknowledgmentItems`: each statement is its own required checkbox on the signing page (an acknowledgment section without statements gets one "I have read and agree" box). `submitSignedAgreement` refuses a signature with any box unticked and stores the ticked statements on `SignedAgreement.acknowledgments` and in the HTML snapshot. Templates may use `{{instructorSharePercent}}` / `{{studioSharePercent}}`, filled from the instructor's percentage rate in both `getAgreementForSigning` and the snapshot; an unfillable placeholder refuses to show or sign. IP address and user agent are now the caller's (were a placeholder string). The instructor page links to the signed copy; payment setup points to Square Payroll and never collects bank or tax numbers |
| Signing link and paper copy from the instructor page | Complete | n/a | A `deliveryMethod: 'link'` request needs no email and queues none; the panel shows the signing link with Copy link on any pending request (shared by text or Messenger), and resend refuses a request with no email. "Print paper copy" opens `/instructors/<id>/agreement?template=<id>` (admin), which fills the instructor's pay split and turns each checkbox statement into an initial line (`PrintableAgreement`); a missing rate refuses to print |
| Classes page | Complete | legacy #9 | `/classes` admin page |
| useInstructors hook | Complete | legacy #9 | `apps/maple-spruce/src/hooks/useInstructors.ts` |
| useClasses hook | Complete | legacy #9 | `apps/maple-spruce/src/hooks/useClasses.ts` |
| Storybook stories | Complete | legacy #9 | `libs/react/*/src/**/*.stories.tsx` |
| **Phase 3c: Registration** | | | |
| Discount domain types + validation | Complete | legacy #9 | `libs/ts/domain/src/lib/discount.ts`, `libs/ts/validation/src/lib/discount.validation.ts` |
| Discount Cloud Functions (6) | Complete | legacy #9 | `libs/firebase/maple-functions/get-discounts/`, etc. |
| Registration domain types + validation | Complete | legacy #9 | `libs/ts/domain/src/lib/registration.ts`, `libs/ts/validation/src/lib/registration.validation.ts` |
| Registration Cloud Functions (5) | Complete | legacy #9 | `libs/firebase/maple-functions/get-registrations/`, etc. |
| Square PaymentsService | Complete | legacy #9 | `libs/firebase/square/src/lib/payments.service.ts` |
| createRegistration (public, with payment) | Complete | legacy #9 | `libs/firebase/maple-functions/create-registration/` |
| cancelRegistration (admin, with refund) | Complete | legacy #9 | `libs/firebase/maple-functions/cancel-registration/` |
| Partial refunds on class registrations: Full / Half / Other amount in the registration dialog; `cancelRegistration({ refund, refundCents })` cancels, refunds that much (card before gift card), leaves the registration `cancelled` without `refundedAt` so the rest can go back later | Complete | - | `cancel-registration.ts`, `RegistrationDetailDialog.tsx`, `refundAmountError` / `halfRefundCents` / `allocateRefundParts` in `libs/ts/domain` |
| Enhanced getPublicClass | Complete | legacy #9 | Instructor names, categories, spot counts (single-class endpoint; `getPublicClasses` removed in favor of Webflow CMS list) |
| Move a registration to another class (make-ups, wrong date): button in the registration dialog, picker of upcoming classes with room, confirm screen with the price difference as information only; links and history on both sides; only the new class's instructor is paid. Replaces `tools/transfer-registration.ts`; `tools/link-moved-registrations.ts` links the ones that script moved | In Review | #48 (part) | `registrations/moveRegistration`, `libs/ts/domain/src/lib/registration-move.ts`, `MoveRegistrationDialog.tsx` |
| Admin UI (Discounts + Registrations pages) | Complete | legacy #9 | `/discounts`, `/registrations` |
| Public registration flow | Complete | legacy #9 | Webflow embed via `apps/webflow-components/src/RegistrationWidget.tsx` (admin-app POC `/register` pages removed) |
| Short registration form (option beside the full one) | Complete, off by default | - | `layout="short"` on `RegistrationCheckoutForm` (`ShortRegistrationFields.tsx`, `ShortCostLines.tsx`); Webflow setting "Form Layout" (`formLayout`), or `?design=new` on the page. Display only: same handlers and same data sent as the full form |
| Confirmation email on every payment path | Complete | | `queueRegistrationConfirmation` in `libs/firebase/functions/src/lib/registration-confirmation.utility.ts`: card checkout, hosted checkout and POS class sales send the same `registration-confirmation` mail + `class.ics`, one per payment (fixed mail doc id) |
| useDiscounts + useRegistrations hooks | Complete | legacy #9 | `libs/react/data/src/lib/` |
| Storybook fixtures | Complete | legacy #9 | `apps/maple-spruce/.storybook/fixtures/` |
| Class minimum enrollment + staff alert | Complete | - | Admin-only `Class.minimumEnrollment` (form field, validation ≤ capacity). The daily `sendClassReminders` job emails `ADMIN_ALERT_EMAIL` once per class when confirmed seats are below the minimum on the ET day 7 days before the first session (`underMinimumAlertSentAt` marker). Alert only: nothing is cancelled, refunded or sent to students. The Home Inbox also shows a `class-under-minimum` row while the first session is within 7 days (urgent inside 3), which clears itself once enough seats are confirmed or the class is unpublished. `libs/firebase/maple-functions/send-class-reminders/src/lib/under-minimum-alert.ts`, `libs/ts/domain/src/lib/inbox.ts` |

## Webflow Go-Live (COMPLETE)

Site is published and live with Facebook/Instagram ads running. Closed issues: #112, legacy #126, legacy #127, legacy #129, legacy #131, legacy #132, legacy #135, legacy #137.

| Feature | Status | Issue | Notes |
|---------|--------|-------|-------|
| Pre-opening messaging | **Complete** | - | Banner in maple-nav component (all pages), `pre-opening-banner` style, contact link |
| Content accuracy fixes | **Complete** | legacy #113 | Jam times, typos, open hours refs fixed |
| Fix broken nav links | **Complete** | legacy #113 | 5 broken hrefs in maple-nav fixed |
| Our Story text update | **Complete** | - | "soft opening mid-2026" → "Opening May 2026" |
| Music Lessons page | **Complete** | - | `/music-lessons` — pricing, policies, instrument loan program |
| Craft Classes page | **Complete** | - | `/classes` — 6 class offerings with pricing, pathway, policies |
| Featured class on `/upcoming-classes` | **Complete** | - | Admin class form switch → `Class.isFeatured` → CMS `is-featured` → large card while seats remain (`docs/design/upcoming-classes-redesign/`) |
| Shop page | **Complete** | - | `/shop` — What we carry, Etsy link, consignment info |
| Navigation updated | **Complete** | - | Music Lessons + Shop added to maple-nav dropdowns |
| SEO on new pages | **Complete** | - | All 3 new pages have SEO titles + descriptions + OG tags |
| Publish site | **Complete** | - | Site is live |

**Post-launch quality improvements (remaining):**

| Feature | Status | Issue | Notes |
|---------|--------|-------|-------|
| Fix Artists page 404 | Pending | legacy #114 | CMS template page returns 404 |
| Clean CMS test data | Pending | legacy #114 | Replace with real artist profiles |
| SEO metadata (existing pages) | Pending | legacy #115 | Some existing pages still need SEO |
| Google Analytics setup | Pending | legacy #116 | No tracking configured |
| Fix Webflow style inconsistencies | Pending | [legacy #7](legacy #7) | Hardcoded colors, style bugs |
| Image alt text | Pending | legacy #118 | ~10 images missing alt text |
| Clean up class names/styles | Pending | [#6](https://github.com/Maple-and-Spruce/maple-and-spruce/issues/6) | 37 default names, 311 empty styles |
| Canonical domain + sitemap | Pending | legacy #120 | Dual domains, sitemap 404 |
| Responsive bug fixes | Pending | [legacy #9](legacy #9) | Card padding, visual bugs |
| Align admin MUI theme to Webflow | Pending | [legacy #10](legacy #10) | Update MUI colors to match Webflow |

## Phase: Webflow Customer Interactions (In Progress)

Phased rollout of customer-facing interactions on the Webflow site.

| Epic | Status | Issue | Notes |
|------|--------|-------|-------|
| **A: Artists on Webflow** | Not Started | [legacy #16](legacy #16) | Artist profiles synced to Webflow CMS |
| **B: Class Browsing on Webflow** | Not Started | legacy #162 | Public class listings on Webflow |
| **C: Payment & Registration Testing** | **In Progress** | legacy #163 | End-to-end payment tested in dev with Square sandbox |
| **D: Class Registration with Payment** | **In Progress** | legacy #164 | React Code Component working on Webflow (legacy PR #201) |

### Webflow Registration Component (legacy PR #201)

| Feature | Status | Location |
|---------|--------|----------|
| Webflow Code Component library | **Complete** | `apps/webflow-components/` |
| Registration widget (React) | **Complete** | `apps/webflow-components/src/RegistrationWidget.tsx` |
| Registration form in the page's own HTML | **In Review** | `apps/webflow-components/src/lib/instant-form.ts`. On when Webflow's **Spots Display** prop is bound to the class field |
| Shadow DOM + MUI styling | **Complete** | `@webflow/emotion-utils` decorator |
| Shadow DOM + Square SDK | **Complete** | External card mount workaround in `SquareCardForm.tsx` |
| Published to workspace | **Complete** | Katie's Workspace, "Maple & Spruce Components" |
| Test page | **Complete** | `mapleandsprucefolkarts.com/test-class-enrollment` |
| CMS-bound class pages | Not Started | Needs #139-145, legacy #202 |

### Private group hours (#272, In Progress)

A class can be booked as private hours: one group per hour, a flat price per group (ADR-038).

| PR | Status | Scope |
|----|--------|-------|
| 1. Format, hours and the admin form | **In Review** (#273) | `Class.format`, hours as sessions, class form, duplicate, list chip; off sale until PR 2 |
| 2. Booking an hour | **In Review** (#274) | Day and time picker + group size in the widget, `slotStart`/`groupSize`, one group per hour in checkout, hour on receipts/emails/reminders, Webflow "hours open" |
| 3. Admin by hour | **In Review** (#275) | Roster grouped by hour, hour on registrations, dashboard and payouts count hours |
| 4. Waitlist by hour | **In Review** | Waitlist per hour; when an hour reopens, everyone waiting on it is emailed |
| 5. Start times per date | **In Review** | Class form switch "Use different start times for each date"; each date keeps its own hours, and editing loads them back per date |

### Waitlist follow-up (In Review)

Past waitlisters are matched with open classes in the same category; Katie reviews and sends one
email per signup from the portal. See `docs/guides/waitlist-follow-up.md`.

| Feature | Status | Location |
|---------|--------|----------|
| Matching rules and email wording | **In Review** | `libs/ts/domain/src/lib/waitlist-follow-up.ts` |
| Review, send, opt-out | **In Review** | `libs/firebase/maple-functions/class-waitlist/` |
| Inbox row, review page, opt-out page | **In Review** | `apps/maple-spruce/src/components/waitlist-follow-up/` |

### Free cancellation date (In Review)

Airbnb-style "Free cancellation until <date>" for class registrations, two weeks before the
class, shown only while it is ahead. See `docs/guides/free-cancellation.md`.

| Feature | Status | Location |
|---------|--------|----------|
| Deadline rule | **In Review** | `libs/ts/domain/src/lib/free-cancellation.ts` |
| Checkout + confirmation screen line | **In Review** | `FreeCancellationNote` in `libs/react/registrations` |
| Confirmation email line | **In Review** | `registration-confirmation` template |
| Cancel page widget | **In Review** | `apps/webflow-components/src/CancelRegistrationWidget.tsx` |
| Customer cancels and is refunded online (#130, #21) | **Complete** | `registrationPayments/cancelOwnRegistration` |
| Cancel page asks why | **In Review** | `libs/ts/domain/src/lib/cancellation-reason.ts` |
| Handed to Katie when unusual (email + Inbox) | **In Review** | `recordCancellationRequest`, Inbox `cancellation-request` |

### Studio Photo Widget

| Component | Status | Location |
|-----------|--------|----------|
| Edge fitting, wire tracing, rendering (pure browser) | **Complete** | `apps/webflow-components/src/lib/studio-photo/` |
| Widget + play story | **Complete** | `apps/webflow-components/src/StudioPhotoWidget.tsx` |
| Webflow component declaration | **Complete** | `apps/webflow-components/src/studio-photo.webflow.tsx` |
| Page `/studio-photo-maker` | Draft | Add the component after the library update, then publish |

### Image2Pages Widget (PR pending)

| Feature | Status | Location |
|---------|--------|----------|
| Image tiling library (pure browser) | **Complete** | `apps/webflow-components/src/lib/image2pages-tile.ts` |
| Unit tests for tiling logic | **Complete** | `apps/webflow-components/src/lib/image2pages-tile.spec.ts` (16 tests) |
| Image2Pages React widget | **Complete** | `apps/webflow-components/src/Image2PagesWidget.tsx` |
| Webflow component declaration | **Complete** | `apps/webflow-components/src/image2pages.webflow.tsx` |
| Published to workspace | **Complete** | `webflow library share` published to Katie's Workspace |
| Embedded on a Webflow page | **Complete** | New "Pattern Scaling Tool" page (`/untitled` slug, draft) with maple-nav + Image to Pages + Footer |

### Customer Self-Service (Complete, #130)

A customer finds their registration at `/cancel` with the confirmation number and email, and can
cancel it for a full refund until two weeks before the class. Rewritten on `main` in #485; the April
branch (`feature/190-registration-lookup`) was never merged and is not needed. How it works, and what
still goes to Katie: `docs/guides/free-cancellation.md`.

## Gift cards for the holidays — Epic #295 (In Progress)

Square owns every card; the admin reads it back live. Printed certificates are printed from
the admin, pre-loaded (#314).

| Piece | Status | Issue |
|---|---|---|
| Square setup, terms, certificate template | Katie | #296 |
| Admin Gift Cards page (totals, cards, history, copy code, how it works) | Done | #297 |
| Register gift card sales skipped by POS capture | Done | #298 |
| Webflow `/gift-cards` page | Draft page made; widget drop + publish in the Designer | #299 |
| Class gifts sold as class vouchers; an unspent one covers one class of its type in full | Done | #498 |
| Give a class seat as a gift: "Who is this seat for?" at class checkout, printable card at `/gift-seat` | Done | `docs/guides/giving-a-seat.md` |
| Pay for classes with a gift card | Done (dark launch: off until `giftCardsEnabled` is turned on in Webflow) | #301 |
| Own buy page with class certificates (`giftCards/purchaseGiftCard`, Webflow Gift Card component, admin "Bought online") | Done | #300 |
| Admin: give a free card (`giftCards/issueGiftCard`), make a register card a class certificate (`giftCards/markClassCertificate`) | Done | #310 |
| Amounts in Admin > Settings, gift certificates per class type, class-type picker on the buy page | Done | #309 |
| Printed pre-loaded certificates (`giftCards/printGiftCertificates`, `getCertificateBatch`, print view after Katie's stained glass design), totals split (given free, printed not yet used), "Gift certificate" register item kept out of products and POS sales | Done | #314 |
| Certificates printed with no money and sold at the register (MAPLE codes), "Printed, not sold yet" count, buyer from the register sale (`getGiftCardBuyer`), search by customer (`searchGiftCardsByCustomer`), replace a lost card (`replaceGiftCard`) | Done | #332 |
| Follow-ups from the live test: class certificate covers sales tax (within its 10% cover), no status codes in customer messages, refund and turn off a card (`closeGiftCard`), shorter admin explainer, first Apply click shows the card | Done (PR open) | #295 |

## Staff Hours

| Piece | Status |
|---|---|
| `/hours`: staff type in shifts with a PIN, no sign-in | Done |
| Money > Staff Hours: check, change and approve shifts into Square timecards | Done |
| Settings > Staff hours: PIN, Square team member, pay rates | Done |
| Home inbox row while shifts wait for approval | Done |

A shift is Shop, Handyman or Lessons, each with its own rate. Lessons are entered as hours only, with
no student: they pay the teacher but do not record or bill a lesson. **Pay lesson hours from these
timecards only**, not also from the Hope records or Teacher Payouts. A kind with no rate set can be
entered but not approved. One staff member is supported.

## Phase 4: Music Lessons - legacy Epic #10

### Teacher Payout Tracking (legacy #283, Complete)

Closes the last follow-up under legacy epic #10. Aggregates what Katie owes each teacher in a date range from two sources: **paid private-pay invoice lines** (via `lessonId` linkback from legacy #280) and **rendered Hope Scholarship lessons** (since Hope is invoiced externally, the rendered status is the signal). Substitutes get credit via a snapshotted `primaryTeacherAtCreateId` on each lesson so later reassignment of a student's primary teacher doesn't retroactively flip attribution.

| Feature | Status | Location |
|---------|--------|----------|
| `Lesson.primaryTeacherAtCreateId` snapshot + stamped on create | **Complete** | `libs/ts/domain/src/lib/lesson.ts` + `create-lesson*/src/lib/*.ts` |
| `wasTaughtBySubstitute` domain helper | **Complete** | `libs/ts/domain/src/lib/lesson.ts` |
| Hope lessons priced from EMA products only (the length table `hope-rates.ts` was removed in #83 part 3; a Hope student on no product is unpriced: listed and flagged "N Hope lessons unpriced"; flat/hourly pay still owed, a percentage share left out of `totalOwedCents`) | **Complete** | `libs/ts/domain/src/lib/hope-product.ts`, `teacher-payout.ts` |
| `teacher-payout.ts` — aggregator + compensation helpers | **Complete** | `libs/ts/domain/src/lib/teacher-payout.ts` (+ 26 unit tests) |
| `getTeacherPayouts` route on the `payouts` router (admin, date range + optional teacher filter) | **Complete** | `libs/firebase/maple-functions/payouts/src/lib/teacher-payouts.ts` |
| Unit test for handler (7) + integration test (end-to-end with mixed sources, substitute flag, teacher filter, empty period) | **Complete** | `apps/functions-integration-tests-teacher-payout/` |
| `useTeacherPayouts` hook | **Complete** | `libs/react/data/src/lib/useTeacherPayouts.ts` |
| `PeriodPicker` + `TeacherPayoutsList` (expandable per teacher, Hope/Private/Sub chips, "Rate not set" warning) | **Complete** | `libs/react/payouts/` |
| Storybook interaction tests (14) | **Complete** | `libs/react/payouts/src/lib/*.stories.tsx` |
| `/payouts` admin page + Music Lessons nav entry | **Complete** | `apps/maple-spruce/src/app/payouts/page.tsx`, `AppShellWrapper.tsx` |

### Class-Instructor Payouts (Complete, 3 PRs)

Contract instructors get `payRate` (0.75 or 0.8) of what the student paid for the class, after discount and before tax. Revenue is split evenly across sessions, and each session is payable once it has ended. Statements are generated on demand (per class, weekly or monthly, #344) and marked paid by hand; the app never moves money. See the domain module's header for the full policy.

| Feature | Status | Location |
|---------|--------|----------|
| Domain: statement builder, per-session proration, cumulative share rounding, refund adjustments, stale check, year total | **Complete** (PR 1) | `libs/ts/domain/src/lib/class-instructor-payout.ts` |
| `getNetAmountPaid` fixed: returns `subtotalCents` (it had subtracted the discount twice and included tax) | **Complete** (PR 1) | `libs/ts/domain/src/lib/registration.ts` |
| Refunds record `refundedAt` / `refundedAmountCents` / `squareRefundId` | **Complete** (PR 1) | `cancel-registration`, `registration.repository.ts` |
| Refunds made in the Square dashboard reach the registration (`squareWebhook` `refund.*`; applied only to a lone web registration, cumulative + idempotent via `squareRefundIds`; partial refunds stay enrolled and surface as `refund-partial`; refunds on a POS or shared payment are flagged as `refund-review` and settled with `cancelRegistration({ refundedInSquare })`, "Already refunded in Square" in the registration dialog) | **Complete** (#144) | `square-webhook.ts`, `RegistrationRepository.applySquareRefund`, `applySquareRefundToRegistration` + `inbox.ts` in `libs/ts/domain` |
| Ledger + statement repositories (transactional generate / mark paid / void, ADR-035) | **Complete** (PR 2) | `libs/firebase/database/src/lib/class-instructor-statement.repository.ts` |
| `payouts` router: preview / generate / list / get / mark paid / void, admin-only | **Complete** (PR 2) | `libs/firebase/maple-functions/payouts/` |
| Vest suites for generate + mark paid | **Complete** (PR 2) | `libs/ts/validation/src/lib/class-instructor-statement.validation.ts` |
| Integration suite (split across months, double generate, race, void + regenerate, refund after payment, gating) + role matrix | **Complete** (PR 2) | `apps/functions-integration-tests-payouts/` |
| `useClassInstructorPayouts` / `useClassInstructorStatement` hooks (router routes, date hydration) | **Complete** (PR 3) | `libs/react/data/src/lib/useClassInstructorPayouts.ts` |
| `MonthStepper`, `ClassInstructorPayoutPreview`, `ClassInstructorStatementsList`, `MarkStatementPaidDialog`, `ClassInstructorStatementView` (4 loading states each, 41 play tests) | **Complete** (PR 3) | `libs/react/payouts/` |
| Statements on demand (#344): generate any time for every finished, unclaimed session, optionally "classes held through" a day; several statements per instructor per month; per-instructor owed (unclaimed + pending statements) and paid this year; paid-by-calendar-year table for the 1099-NEC / workers' comp; `MonthStepper` removed, `ThroughDatePicker` + `InstructorYearTotals` added; integration test of two per-class payments in one month | **Complete** (#344) | `buildOnDemandStatementDraft` in `class-instructor-payout.ts`, `payouts.router.ts`, `class-instructor-payout-data.ts`, `libs/react/payouts/`, `apps/functions-integration-tests-payouts/` |
| Paying after class: "Ready to pay" Home Inbox row for a contract instructor owed for finished classes (same amount as the page, admin-only, clears once paid); seats counted and left out per class; copy amount and memo for Square Payroll; "I paid" records a paid statement in one step and refuses if the amount changed; summary email to the instructor, on by default, never sent twice | **Complete** | `class-instructor-payment.ts`, `payouts/recordClassInstructorPayment`, `payout-summary-email.ts`, `RecordPaymentDialog.tsx` |
| `/payouts` tabs (Lesson teachers / Class instructors, `?tab=classes`) | **Complete** (PR 3) | `apps/maple-spruce/src/app/(admin)/payouts/page.tsx` |
| Printable statement (Print / Save PDF, admin chrome hidden in print) | **Complete** (PR 3) | `apps/maple-spruce/src/app/(admin)/payouts/instructor-statements/[id]/page.tsx` |

### Parent Invoice Delivery + Online Payment (legacy #281, Complete)

Uses Square Invoices API rather than a custom Webflow payment page — Square sends the parent the email + hosted payment page, handles receipts and reminders, and webhooks us back when paid.

| Feature | Status | Location |
|---------|--------|----------|
| Invoice extended with `paymentRecord` / `squareOrderId` / `squareInvoiceId` / `squareSyncError` | **Complete** | `libs/ts/domain/src/lib/invoice.ts` |
| `InvoicesService` wrapper (Square Customers + Orders + Invoices APIs) | **Complete** | `libs/firebase/square/src/lib/invoices.service.ts` |
| `syncInvoiceToSquare` Firestore trigger (draft → sent → Square; void, or paid any way but on the Square invoice → cancel, #104) | **Complete** | `libs/firebase/maple-functions/sync-invoice-to-square/` |
| `square-webhook` extended to handle `invoice.payment_made` | **Complete** | `libs/firebase/maple-functions/square-webhook/src/lib/square-webhook.ts` |
| `InvoiceRepository.markPaidBySquareWebhook` + `findBySquareInvoiceId` | **Complete** | `libs/firebase/database/src/lib/invoice.repository.ts` |
| Payment attribution — manual mark-paid stamps `source: 'admin-manual'` | **Complete** | `InvoiceRepository.update` stamp on paid transition |
| `InvoiceList` surfaces "Paid via Square" / "Marked paid manually" / sync-error chips | **Complete** | `libs/react/invoices/src/lib/InvoiceList.tsx` |
| Unit tests: webhook handler + invoice domain paymentRecord shapes | **Complete** | 4 new (13 total in square-webhook.spec) + 2 new in invoice.spec |
| Integration test: manual mark-paid stamps admin-manual attribution | **Complete** | `apps/functions-integration-tests-invoice/` |
| Storybook interaction tests: attribution badges, sync-error badge | **Complete** | 4 new (32 total in Invoices family) |
| Drive-by: migrated `invoiceValidation` from `create` → `staticSuite` | **Complete** | matches legacy #293 |

### Invoice Initiation — Private Pay (legacy #280, Complete)

| Feature | Status | Location |
|---------|--------|----------|
| Invoice domain type + status transition rules | **Complete** | `libs/ts/domain/src/lib/invoice.ts` (+ 26 unit tests) |
| Invoice Vest validation | **Complete** | `libs/ts/validation/src/lib/invoice.validation.ts` (+ 17 tests) |
| InvoiceRepository (CRUD + issuedAt/paidAt stamps + totals) | **Complete** | `libs/firebase/database/src/lib/invoice.repository.ts` |
| API types | **Complete** | `libs/ts/firebase/api-types/src/lib/invoice.types.ts` |
| Cloud functions (create/get/update/delete) | **Complete** | `libs/firebase/maple-functions/{create,get,update,delete}-invoice*/` |
| **Hope Scholarship server guard** on `createInvoice` | **Complete** | `create-invoice.ts` rejects when `student.isHopeScholarship` |
| **Status-transition enforcement** on `updateInvoice` | **Complete** | `isInvoiceStatusTransitionAllowed` rejects e.g. paid → sent |
| **Draft-only hard delete** on `deleteInvoice` | **Complete** | `isInvoiceDeletable` — sent/paid/void require void instead |
| Integration tests (auth, Hope guard, CRUD lifecycle, transitions, delete-while-draft) | **Complete** | `apps/functions-integration-tests-invoice/` |
| `useInvoices` hook | **Complete** | `libs/react/data/src/lib/useInvoices.ts` |
| `InvoiceList` (status-aware action buttons) | **Complete** | `libs/react/invoices/src/lib/InvoiceList.tsx` |
| `InvoiceBuilderDialog` (signals, Vest, "Add from lesson" picker) | **Complete** | `libs/react/invoices/src/lib/InvoiceBuilderDialog.tsx` |
| Storybook interaction tests | **Complete** | 28 new (action visibility per status, line editing, picker, totals) |
| Wired into `/students/[id]` with Hope guard in UI | **Complete** | `apps/maple-spruce/src/app/students/[id]/page.tsx` |
| Parent invoice email + online payment | **Deferred to legacy #281** | |

### Hope Scholarship Handling (legacy #282, Complete)

| Feature | Status | Location |
|---------|--------|----------|
| Hope flag on Student (set/unset by Katie) | **Complete** | shipped in legacy #278 |
| Hope per-lesson rate constants + helpers | **Removed (#83 part 3)** | prices come only from `HopeProduct` records and `HopeOrder` price stamps; `resolveHopeLessonRate` returns `{ source: 'unpriced' }` with no product |
| `HopeRatesTable` (4-tier, highlight current) | **Complete** | `libs/react/lessons/src/lib/HopeRatesTable.tsx` |
| `HopeScholarshipBanner` on student detail | **Complete** | `libs/react/lessons/src/lib/HopeScholarshipBanner.tsx` |
| Mark-lesson-rendered action (past scheduled lessons) | **Complete** | `LessonList.tsx` + `/students/[id]/page.tsx` |
| Hope filter on `/students` (All / Hope / Private) | **Complete** | `/students/page.tsx` |
| Exclude Hope students from in-app invoice flow | **Deferred to legacy #280** | invoice flow doesn't exist yet |
| Rendered lessons feed teacher payouts | **Data ready** | `Lesson.status='rendered'` records exist; aggregation in legacy #283 |
| Storybook interaction tests | **Complete** | 18 new (rates table, banner, mark-rendered on LessonList) |

### Teacher Weekly Availability — Epic #60 (Complete)

The "My Day → Week / Openings" tabs that let a teacher (Katie) see her week and
find open standing slots for a new student. Blocks are the availability model:
a weekly window a teacher's lessons must fall inside.

| Feature | Status | Location |
|---------|--------|----------|
| LessonBlock domain type + `lessonFitsBlock` / `isLessonUnattributed` (legacy #686) | **Complete** | `libs/ts/domain/src/lib/lesson-block.ts` |
| LessonBlock repository + block-attribution enforcement on lessons (legacy #686) | **Complete** | `libs/firebase/database/src/lib/lesson-block.repository.ts`, `libs/firebase/functions/src/lib/lesson-block.utility.ts` |
| Block admin UI + lesson-dialog block selection + unattributed flag (legacy #689) | **Complete** | `libs/react/lessons/src/lib/LessonBlock*.tsx`, `apps/maple-spruce/src/app/(admin)/lesson-blocks/page.tsx` |
| `getMyWeek` callable — weekly commitments + standing pattern + blocks (legacy #684/#716) | **Complete** | `libs/firebase/maple-functions/get-my-week/` |
| Week tab — calendar grid + This week / Typical week toggle (legacy #685/#722) | **Complete** | `libs/react/lessons/src/lib/MyWeek.tsx` |
| **Openings tab — open chunks within blocks, read-only (legacy #687)** | **Complete** | `libs/ts/domain/src/lib/openings.ts`, `libs/react/lessons/src/lib/MyOpenings.tsx` |
| Openings slot-math unit tests + tab Storybook play tests | **Complete** | `libs/ts/domain/src/lib/openings.spec.ts`, `libs/react/lessons/src/lib/MyOpenings.stories.tsx` |
| My Week page (Week / Today / Openings tabs; opens on Week, route stays `/my-day`) | **Complete** | `apps/maple-spruce/src/app/(admin)/my-day/page.tsx`, `apps/maple-spruce/src/components/my-day/MyWeekPageView.tsx` |
| Needs Attention panel placement — collapsed on the dashboard and above the student table, not on My Day | **Complete** | `apps/maple-spruce/src/app/(admin)/page.tsx`, `apps/maple-spruce/src/app/(admin)/students/page.tsx` |

### Lesson Scheduling (legacy #279, Complete)

| Feature | Status | Location |
|---------|--------|----------|
| Lesson domain type (status incl. `rendered` for legacy #282 forward-compat) | **Complete** | `libs/ts/domain/src/lib/lesson.ts` |
| Lesson + LessonSeries validation (Vest) | **Complete** | `libs/ts/validation/src/lib/lesson.validation.ts` |
| LessonRepository (CRUD + atomic series batch write) | **Complete** | `libs/firebase/database/src/lib/lesson.repository.ts` |
| Lesson API types | **Complete** | `libs/ts/firebase/api-types/src/lib/lesson.types.ts` |
| Lesson Cloud Functions (5) | **Complete** | `libs/firebase/maple-functions/{create,create-series,get,update,delete}-lesson*/` |
| Lesson unit + integration tests | **Complete** | `libs/ts/{domain,validation}/src/lib/lesson*.spec.ts`, `apps/functions-integration-tests-lesson/` |
| useLessons hook (scoped by studentId) | **Complete** | `libs/react/data/src/lib/useLessons.ts` |
| Recurring-date generation helper + tests | **Complete** | `libs/react/lessons/src/lib/series-dates.ts` |
| LessonList + ScheduleLessonDialog + EditLessonDialog (signals, Vest) | **Complete** | `libs/react/lessons/src/lib/` |
| ScheduleLessonDialog opens on a time its block accepts; Move-into-block button; one-off block for a makeup outside the block | **Complete** | `libs/react/lessons/src/lib/ScheduleLessonDialog.tsx`, `libs/ts/domain/src/lib/lesson-block-slot.ts` |
| Storybook interaction tests (20) | **Complete** | `libs/react/lessons/src/lib/*.stories.tsx` |
| Student detail page `/students/[id]` | **Complete** | `apps/maple-spruce/src/app/students/[id]/page.tsx` |
| Student list row links to detail page | **Complete** | `StudentList.tsx` + `/students/page.tsx` |

### Lesson cancellation and credits (#209, Complete)

Studio policy: a family that cancels is still charged, and Katie may give a credit toward a
later lesson. There is no credit balance: rescheduling with a credit moves the cancelled
lesson's payment (the charge or invoice line that named it) onto the new lesson.

| Feature | Status | Location |
|---------|--------|----------|
| `Lesson.creditForLessonId` + `creditLessonId` / `replaceCoveredLesson` | **Complete** | `libs/ts/domain/src/lib/lesson.ts` |
| `lessons/rescheduleLessonWithCredit` route (book replacement → move payment → cancel original; retry-safe) | **Complete** | `libs/firebase/maple-functions/lessons/src/lib/reschedule-lesson-with-credit.ts` |
| `moveCoveredLesson` (charge) / `moveLineLesson` (invoice) | **Complete** | `libs/firebase/database/src/lib/{lesson-scheduled-charge,invoice}.repository.ts` |
| `CancelLessonDialog` (Cancel / Cancel and reschedule with a credit) | **Complete** | `libs/react/lessons/src/lib/CancelLessonDialog.tsx` |
| Cancel on Upcoming lessons, "Credit" chip; Activity links cancelled ↔ replacement | **Complete** | `UpcomingLessonsCard.tsx`, `LessonBillingTable.tsx`, `/students/[id]/page.tsx` |
| Unit + integration + Storybook play tests | **Complete** | `reschedule-lesson-with-credit.spec.ts`, `apps/functions-integration-tests-lesson/src/lesson-credit.spec.ts`, `CancelLessonDialog.stories.tsx` |
| Weather (#210): reschedule with a credit (`cancelledFor: 'weather'`) or hold online (`Lesson.virtual`) | **Complete** | `CancelLessonDialog` weather variant, Weather / In person on Upcoming + Activity |
| Online lessons keep their calendar event (teacher's week) with no room (`lessonOccupiedRoom`) | **Complete** | `libs/ts/domain/src/lib/lesson.ts`, `on-lesson-write.ts`, `update-lesson.ts` |
| Book, edit or switch a single lesson to online ("Online lesson" in the dialogs, "Make online" in the ⋮ menu). It needs no block and no room; back in person it takes a block that covers its time, if there is one | **Complete** | `OnlineLessonSwitch.tsx`, `lesson-actions.ts`, `create-lesson.ts`, `update-lesson.ts` |
| Warn when a lesson being added, edited or booked from Next lessons overlaps another of the same teacher's that the room check does not cover (online, or another room). It never stops the save | **Complete** | `TeacherOverlap.tsx`, `overlappingLessons` in `lesson.ts`, `useTeacherLessons.ts` |
| Push back a week: `lessons/pushLessonsBack` moves a lesson and every later one together (wall-clock across DST, room checked excluding the lessons moving, nothing written on refusal); Change on Next lessons + Push back on Upcoming | **Complete** | `libs/ts/domain/src/lib/push-lessons-back.ts`, `push-lessons-back.ts` (route), `PushLessonsBackDialog.tsx`, `apps/functions-integration-tests-lesson/src/push-lessons-back.spec.ts` |
| "Online" label on My Week (own lessons, `MyWeekCommitment.online`) and the Today card | **Complete** | `get-my-week.ts`, `MyWeek.tsx`, `MyDayLessonCard.tsx` |

### Student Records (legacy #278, Complete)

| Feature | Status | Location |
|---------|--------|----------|
| Student domain type (w/ Instrument + LessonLength enums) | **Complete** | `libs/ts/domain/src/lib/student.ts` |
| Student validation (Vest) | **Complete** | `libs/ts/validation/src/lib/student.validation.ts` |
| StudentRepository | **Complete** | `libs/firebase/database/src/lib/student.repository.ts` |
| Student API types | **Complete** | `libs/ts/firebase/api-types/src/lib/student.types.ts` |
| Student CRUD Cloud Functions (5) | **Complete** | `libs/firebase/maple-functions/{create,get,get-list,update,delete}-student/` |
| Student unit + integration tests | **Complete** | `libs/ts/{domain,validation}/src/lib/student*.spec.ts`, `apps/functions-integration-tests-student/` |
| useStudents hook | **Complete** | `libs/react/data/src/lib/useStudents.ts` |
| StudentList + StudentForm (Preact signals, Vest) | **Complete** | `libs/react/students/src/lib/` |
| Storybook interaction tests (24) | **Complete** | `libs/react/students/src/lib/*.stories.tsx` |
| Admin /students page + Music Lessons nav group | **Complete** | `apps/maple-spruce/src/app/students/page.tsx`, `AppShellWrapper.tsx` |

## Phase 4.5: Calendar System (Complete)

| Feature | Status | Location |
|---------|--------|----------|
| CalendarEvent domain type | **Complete** | `libs/ts/domain/src/lib/calendar-event.ts` |
| CalendarEvent validation | **Complete** | `libs/ts/validation/src/lib/calendar-event.validation.ts` |
| CalendarEventRepository | **Complete** | `libs/firebase/database/src/lib/calendar-event.repository.ts` |
| Calendar API types | **Complete** | `libs/ts/firebase/api-types/src/lib/calendar-event.types.ts` |
| Calendar CRUD Cloud Functions (5) | **Complete** | `libs/firebase/maple-functions/{get,create,update,delete}-calendar-event{,s}/` |
| useCalendarEvents hook | **Complete** | `libs/react/data/src/lib/useCalendarEvents.ts` |
| Calendar event components | **Complete** | `libs/react/events/` (CalendarEventList, CalendarEventForm, CalendarEventFilterToolbar) |
| Admin /events page | **Complete** | `apps/maple-spruce/src/app/events/page.tsx` |
| ICS feed generation library | **Complete** | `libs/ts/calendar/` |
| ICS feed Cloud Functions (6) | **Complete** | 5 feeds + adhoc proxy (`calendarClassesFeed`, etc.) |
| onClassWrite Firestore trigger | **Complete** | Auto-generates CalendarEvents from published classes |
| Firebase Hosting rewrites | **Complete** | `/calendar/*.ics` routes to feed functions |
| Public calendar display | **Complete** | Open Web Calendar (self-hosted on Vercel), embedded in Webflow via iframe. See ADR-025. |

## Ad attribution — Meta Conversions API

Server-side twins for every browser Pixel conversion. The browser half is lost
to ad blockers and Safari ITP at an unknown rate; the server half is what
survives, and a shared `event_id` keeps the pair from double-counting.

| Feature | Status | Location |
|---------|--------|----------|
| Shared CAPI client (hashing, `buildUserData`, bounded `fetch`) | Complete | `libs/firebase/meta-capi/` |
| Mock Graph server for integration tests | Complete | `libs/firebase/meta-capi-test-mock-server/` |
| Tally newsletter `Lead` (routed by form id to the owning pixel) | Complete | `tally-lead-webhook/` |
| Craft-class `Purchase` (Firestore trigger) | Complete | `send-registration-conversion/` |
| Craft-class GA4 `purchase` (server-side, same trigger) | Complete | `send-registration-conversion/`, `webflow-components/src/lib/ga-attribution.ts` |
| Music Together `Purchase` (Firestore trigger) | Complete | `send-music-together-conversion/` |
| **MT demo RSVP `Schedule` (inline in the callable)** (legacy #781) | **Complete** | `add-music-together-demo-rsvp/` + `libs/firebase/meta-capi/src/lib/music-together-top-funnel.ts` |
| **MT interest signup `Lead` (inline in the callable)** (legacy #781) | **Complete** | `add-music-together-interest/` |
| **Attribution persisted on demo/interest docs** (legacy #781) | **Complete** | `libs/firebase/database/src/lib/utilities/meta-attribution.fields.ts` |
| **`ct` / `st` / `zp` / `country` / `external_id` match keys** (legacy #781) | **Complete** | `meta-capi.ts` (`hashLocationToken`, `hashZip`) + `us-address.ts` |
| Separate dev pixel (dev signups currently hit prod attribution) | **Not Started** | [legacy #78](legacy #78) |

### Newsletter revenue — MailerLite orders (#262)

| Feature | Status | Location |
|---------|--------|----------|
| MailerLite e-commerce client (product upsert, idempotent order, never subscribes) | Complete | `libs/firebase/mailerlite/` |
| Mock MailerLite server, built from live responses | Complete | `libs/firebase/mailerlite-test-mock-server/` |
| Craft-class order on confirmation (same trigger as Meta + GA4) | Complete (prod shop `189210`) | `send-registration-conversion/` |
| Opt-in box at registration, added to Class Attendees (#35, #37, #38) | Complete | `docs/guides/class-email-opt-in.md` |
| Class texts: opt-in, day-of reminder and review link via Twilio | Built, switched off until the carriers approve | `docs/guides/class-texts.md` |
| Day-after email with the Google review link | Complete | `send-class-reminders/src/lib/class-follow-up.ts` |
| MailerLite universal script on the Webflow site | Not Started | `docs/guides/mailerlite-revenue-attribution.md` |
| Refund updates the order; Music Together and Craft Club | Not Started | #262 Phase 3 |

The demo RSVP is the conversion the MT program optimizes against — paid
enrollment is weeks later and in single digits, so `Purchase` alone can never
train a bidder. Full rationale (inline vs trigger, why the top-funnel
`event_id` is a hash, match-key rules) in
`docs/guides/music-together-ad-tracking.md`.

## Rooms: Availability and Booking — Epic #39 (In Progress)

Rooms are shared by music lessons, classes, Music Together and ad hoc uses. Admins manage the list on `/rooms`. Room occupancy is tracked via `CalendarEvent.room`; the portal is the source of truth. See #39 for product decisions and architecture.

| Feature | Status | Location |
|---------|--------|----------|
| `Room` domain type + `getRoomStatus` logic | **Complete** (PR 1, legacy #468) | `libs/ts/domain/src/lib/room.ts` |
| `room` field on CalendarEvent + Class | **Complete** (PR 1, legacy #468) | flows through `onClassWrite` |
| `onLessonWrite` trigger (lessons → private room events) | **Complete** (PR 1, legacy #468) | `libs/firebase/maple-functions/on-lesson-write/` |
| Managed rooms: add, rename, retire | **Complete** | `rooms` collection, `RoomRepository`, `calendar/getRooms` + `createRoom` + `updateRoom`, `useRooms`, `/rooms` page. `RoomSelect` (`libs/react/rooms`) is the picker in every form. The Spruce Room (`spruce`) is built in, is the lesson default, and can't be retired |
| Weekly repeats block every week | Not built | `CalendarEventRepository.findByRoomInRange` reads an event's first date only |
| `getRoomSchedule` Cloud Function | **Complete** (PR 1, legacy #468) | `libs/firebase/maple-functions/get-room-schedule/` |
| Dashboard "Spruce Room right now" widget | **Complete** (PR 1, legacy #468) | `libs/react/events/src/lib/RoomStatusCard.tsx` — now shown only to roles without admin/clerk (teachers); the admin/clerk Home is the #235 card grid |
| Home dashboard redesign, PR 1: date header + card grid (Today timeline, Recent registrations, Classes this week) | **Complete** (PR 1 of #235) | `apps/maple-spruce/src/components/dashboard/`, `lessons/getStudioDay` route, `lessonPaymentState` (`libs/ts/domain`), `useStudioDay`. Low Stock widget removed |
| Home dashboard redesign, PR 2: Inbox card | **Complete** (PR 2 of #235) | `InboxCard` in `apps/maple-spruce/src/components/dashboard/`; `lessons/getInbox` + `lessons/dismissInboxItem` routes; `buildInboxItems` freshness rules (`libs/ts/domain/src/lib/inbox.ts`); `InboxDismissalRepository` (`inboxDismissals`); `useInbox` with optimistic Mark done. Pending sync conflicts moved from their own card into the Inbox. Nav badge not built |
| Home dashboard redesign, PR 3: Sales card (net and gross sales, transactions, average sale; Today / 7 days / This month against the same stretch before; Shop / Classes / Lessons / Other). M&S Square account only | **In Review** (PR 3 of #235) | `SalesCard` + `sales-view.ts` in `apps/maple-spruce/src/components/dashboard/`; `productCatalog/getSalesSummary`; definitions and totals in `libs/ts/domain/src/lib/sales-summary.ts`; `OrdersService.searchSales`; `useSalesSummary` (5 minute cache) |
| Inbox page, grouping and auto-clear: one row per kind on the Home card; `/inbox` lists every item, with Mark all done and a Done list with Put back; items clear themselves after 45 days except money and refund requests; a lesson with two problems is one row | **In Review** | `InboxPanel` + `inbox-view.ts`; `sortOutInbox` in `libs/ts/domain/src/lib/inbox.ts`; `lessons/restoreInboxItem` route |
| Class calendar on Home: one quiet line, a question when a month needs planning, a month planning page that saves drafts; waiting drafts, slow classes and waitlist demand as Inbox items | **In Review** | `ClassCalendarBar`, `PlanMonth` (`/classes/plan`); rules in `libs/ts/domain/src/lib/class-planning.ts`; `classes/getClassMonthPlans` + `setClassMonthPlan` (`classMonthPlans`); `docs/guides/class-calendar-planning.md` |
| Customer notes surfaced | **Complete** | Home Inbox `registration-note` row for a class registration's customer note, or a Music Together family's accommodations, made in the last 30 days (paid, not cancelled); Mark done clears it, keyed per registration so a staff edit does not bring it back. Links to `/classes/<id>/roster?registration=<id>`, which opens that registration. Roster rows show the note under the customer's name (`RegistrationNoteLine`), the roster header counts notes, and Recent registrations marks noted rows. Reads: `RegistrationRepository.findCreatedSince` / `MusicTogetherRegistrationRepository.findCreatedSince` (single-field range). Staff are emailed (`ADMIN_ALERT_EMAIL`) when a class registration with a note, or a Music Together registration with accommodations, is confirmed; sent from the existing `sendRegistrationConversion` / `sendMusicTogetherConversion` triggers, once per registration via `noteAlertSentAt` (#327). Staff keep their own `Registration.staffNotes` (editable in the registration dialog, admin/clerk); `updateRegistration` refuses to change the customer's `notes` (#326). Class instructors (no portal login) get an email the day before a class's first session listing the customer notes on seated registrations, only when there is one and only if the instructor has an email; replies go to `ADMIN_ALERT_EMAIL`; once per class via `Class.instructorNotesSentAt` (`send-class-reminders/src/lib/instructor-class-notes.ts`, #325). |
| Ad hoc room booking form | **Complete** | `libs/react/events/src/lib/BookRoomForm.tsx`, `/book-room` |
| Day strip + conflict warnings in scheduling flows | **Complete** | `libs/react/rooms/src/lib/RoomAvailability.tsx` |

## Admin User Management — Complete

Admin `/users` page lists every Firebase Auth user with admin status. Admins can grant or revoke the admin role on others. Self-protection: an admin cannot revoke their own admin role.

**Adding a staff member:** the login page is sign-in only. Create the account in Firebase Console → Authentication → **Add user**, have them use **Forgot password** on `/login` to set their own password, then grant roles from `/users`.

| Layer | Status | Path |
|------|--------|------|
| `AppUser` domain type | **Complete** | `libs/ts/domain/src/lib/app-user.ts` |
| API types | **Complete** | `libs/ts/firebase/api-types/src/lib/user.types.ts` |
| Cloud functions (`listUsers`, `grantAdminRole`, `revokeAdminRole`) | **Complete** | `libs/firebase/maple-functions/{list-users,grant-admin-role,revoke-admin-role}/` |
| `useUsers` data hook | **Complete** | `libs/react/data/src/lib/useUsers.ts` |
| `UserList` + `UserRolesDialog` components | **Complete** | `libs/react/users/` |
| `/users` admin page + nav link | **Complete** | `apps/maple-spruce/src/app/(admin)/users/page.tsx` |

## Timekeeping — Retired (2026-05-09)

Replaced by Square Shifts (clock-in via Square POS on iPad) feeding Square Payroll. The custom `/timesheet` and `/employees` pages plus the time-entry/employee Cloud Functions and `Role.Employee` were retired before any usage. Square is now the source of truth for hours, rates, and payroll.

## Deferred to Phase 5 (Store Opening)

| Feature | Status | Issue | Notes |
|---------|--------|-------|-------|
| Etsy integration | Deferred | legacy #4 | Blocked on API approval |
| Sales tracking | Deferred | legacy #5 | Not valuable without store |
| Payout reports | Deferred | legacy #6 | Depends on sales |

## Square Integration (legacy #69) - Complete

Square foundation is complete. Ready for Product Management integration.

| Task | Status | Notes |
|------|--------|-------|
| Square secrets configured | Complete | Per-project pattern (same name in dev/prod projects) |
| Square utility library | Complete | `libs/firebase/square/` with Catalog & Inventory services |
| Product type refactored | Complete | `squareCache` for cached data, clear ownership boundaries |
| ADR for sync strategy | Complete | ADR-013: webhooks + lazy refresh + periodic sync |
| Webhooks | Complete | `squareWebhook` function deployed to both environments |
| Dev environment | Complete | Separate Firebase project + Vercel app |

## Product Management (legacy #3) - Complete

- ~~ProductForm status enum mismatch~~ - Fixed
- ~~ProductForm missing quantity field~~ - Fixed
- ~~Wire up CRUD to Square~~ - Product create/update calls Square first
- ~~Artist dropdown~~ - Replaced manual artistId text input
- ~~Artist info display~~ - Shows artist name in table
- **Category dropdown** - Products can be assigned to categories
- **MUI DataGrid table** - Replaced card grid with sortable/filterable table
- **Filter toolbar** - Search, category, artist, status, in-stock filters

## Category Management - Complete

| Task | Status | Notes |
|------|--------|-------|
| Category domain types | Complete | `libs/ts/domain/src/lib/category.ts` |
| Category API types | Complete | `libs/ts/firebase/api-types/src/lib/category.types.ts` |
| Category validation | Complete | `libs/ts/validation/src/lib/category.validation.ts` |
| CategoryRepository | Complete | `libs/firebase/database/src/lib/category.repository.ts` |
| Cloud Functions | Complete | `products/*` routes: getCategories, createCategory, updateCategory, reorderCategories, deleteCategory |
| useCategories hook | Complete | `apps/maple-spruce/src/hooks/useCategories.ts` |
| Categories page | Complete | `/categories` with full CRUD UI |
| ProductForm dropdown | Complete | Category selection in product form |

## Infrastructure Tasks (COMPLETE)

| Task | Status | Issue |
|------|--------|-------|
| Deploy Functions to Firebase | Complete | legacy #22 |
| CI/CD for Functions | Complete | legacy #23 |
| Testing infrastructure | Complete | legacy #24 |

## Storybook & Testing Infrastructure (legacy #24) - Complete

| Task | Status | Notes |
|------|--------|-------|
| Storybook setup | Complete | `@storybook/nextjs` v10 with Nx integration |
| Mock data fixtures | Complete | `apps/maple-spruce/.storybook/fixtures/` |
| Firebase mocks | Complete | `apps/maple-spruce/.storybook/mocks/firebase.ts` |
| ImageUpload stories | Complete | All states: idle, previewing, uploading, success, error, removed |
| DeleteConfirmDialog stories | Complete | All 3 variants (artists, categories, inventory) |
| Chromatic workflow | Removed (2026-09) | — |
| Storybook build in CI | Complete | Added to `.github/workflows/build-check.yml` |
| Remaining component stories | Complete | All 15 components have stories with proper fixtures |
| Vitest workspace config | Complete | `vitest.workspace.ts` |
| Validation unit tests | Complete | 7 test files, 139 tests |
| Domain unit tests | Complete | `product.spec.ts`, 25 tests |
| Unit tests in CI | Complete | Added to `.github/workflows/build-check.yml` |
| Integration test app | Complete | `apps/functions-integration-tests/` (ADR-027) |
| Integration test utilities | Complete | Auth, Firestore, HTTP client helpers for emulator |
| calculateRegistrationCost tests | Complete | 24 tests covering all discount types, validation, eligibility |
| Artist CRUD starter tests | Complete | Auth guards + CRUD lifecycle |
| Integration tests in CI | Complete | Separate job with Java 25 + Firebase emulators |
| Firebase emulator config | Complete | Auth (9099), Firestore (8080) added to `firebase.json` |
| Vercel deployment | Pending | `storybook.maple-and-spruce.com` |

## Agreement & Waiver System - legacy Epic #320

### Phase 1: Foundation (Complete, legacy #321)

| Feature | Status | Location |
|---------|--------|----------|
| Domain types (template, request, signed agreement) | **Complete** | `libs/ts/domain/src/lib/agreement-*.ts` |
| Repositories (3 collections) | **Complete** | `libs/firebase/database/src/lib/agreement-*.repository.ts` |
| Validation suites (template + signing) | **Complete** | `libs/ts/validation/src/lib/agreement-*.validation.ts` |
| 12 Cloud Functions (CRUD, signing, admin) | **Complete** | `libs/firebase/maple-functions/*-agreement-*/` |
| Auto-attach agreements during registration | **Complete** | `libs/firebase/maple-functions/create-registration/` |
| Agreement request expiry cleanup | **Complete** | `libs/firebase/maple-functions/expire-agreement-requests/` |

### Phase 2: Signing Flow (Complete)

| Feature | Status | Location |
|---------|--------|----------|
| SigningForm component (signature_pad) | **Complete** | `libs/react/agreements/src/lib/SigningForm.tsx` |
| SignatureCanvas component | **Complete** | `libs/react/agreements/src/lib/SignatureCanvas.tsx` |
| Public signing page `/sign/:token` | **Complete** | `apps/maple-spruce/src/app/sign/[token]/page.tsx` |
| Kiosk mode support | **Complete** | `?kiosk=true` query param |
| Agreement template editor dialog | **Complete** | `libs/react/agreements/src/lib/AgreementTemplateForm.tsx` (legacy #333) |

### Phase 3: Registration Integration (legacy PR #343)

| Feature | Status | Location |
|---------|--------|----------|
| `signingRequirement` field on templates | **Complete** | `libs/ts/domain/src/lib/agreement-template.ts` |
| `getRequiredAgreementsForClass` Cloud Function | **Complete** | `libs/firebase/maple-functions/get-required-agreements-for-class/` |
| Required agreement validation before payment | **Complete** | `libs/firebase/maple-functions/create-registration/` |
| Inline signing step in checkout form | **Complete** | `libs/react/registrations/src/lib/RegistrationCheckoutForm.tsx` |
| Webflow widget agreement integration | **Complete** | `apps/webflow-components/src/RegistrationWidget.tsx` |
| Signing requirement admin UI | **Complete** | Radio group in `AgreementTemplateForm.tsx` |
| Confirmation email: signed vs deferred states | **Complete** | `tools/seed-email-templates.ts` |

### Phase 4: Enhancements (Not Started)

| Feature | Status | Issue |
|---------|--------|-------|
| SMS delivery via Twilio | Not Started | #30 |
| Kiosk mode improvements | Not Started | — |
| Bulk re-send | Not Started | — |
| PDF export | Not Started | — |

## Craft Club — recurring studio-access membership (In Progress)

Members pay a flat $30/month (Square Subscriptions API) for scheduled studio
access; materials are charged separately at the POS. Approved-only signup, with
magic-link self-service management. Delivered in phases.

| Phase | Scope | Status |
|-------|-------|--------|
| 1 | Data model + repository + Vest validation + admin approve/list UI (`/craft-club`) + `getCraftClubMembers` / `approveCraftClubMember` / `updateCraftClubMember` | **Complete (legacy PR #507)** |
| 2 | Square $30/mo plan (`tools/create-craft-club-plan.ts`) + cards/subscriptions/customers services + signup Webflow widget + `checkCraftClubEligibility` / `createCraftClubSubscription` / `requestCraftClubAccess` (unit + interaction + integration tests) | **Complete (legacy PR #509)** |
| 3 | Magic-link self-service: hashed single-use token + session repos, `requestCraftClubManageLink` / `startCraftClubSession` / `getCraftClubSubscription` / `cancelCraftClubSubscription` / `updateCraftClubPaymentMethod`, manage Webflow widget (unit + interaction + integration). E2E happy-path deferred to its own follow-up (needs a new Vite harness app + sandbox subscription fixtures). | **Complete (legacy PR #521)** |
| 4 | `squareWebhook` subscription reconciliation (status + paid-through), admin pause/resume/cancel (`admin*CraftClubSubscription`) + UI buttons, welcome/cancellation emails. Unit + integration. | **In Progress** |

**Remaining after Phase 4:** the deferred self-service E2E happy path (new Vite harness app + sandbox fixtures). One-time go-live setup: run `tools/create-craft-club-plan.ts` for sandbox + prod (fill `CRAFT_CLUB_PLAN_VARIATION_ID`), run `tools/seed-email-templates.ts`, and subscribe to `subscription.*` events in the Square dashboard.

## Lesson billing — epic #51 (In Progress)

Katie and Nathan already vaulted a family's card in Square and charged it by hand every
month. This makes that reliable without becoming autopay-by-surprise: one ledger
(`LessonScheduledCharge`), invoicing that only ever happens because a person said so, and
one card at the end of a lesson that carries the whole conversation.

| Feature | Status | Notes |
|---------|--------|-------|
| `LessonScheduledCharge` ledger + rules + daily `runLessonBilling` | **Complete** | Status lease, deterministic id keyed on the first lesson, `coveredLessonIds`; `triggerLessonBilling` is the admin-callable twin |
| Booked lessons, not generated (#157, epic #156; ADR-034) | **Complete** | The weekly time books nothing; `planNextLessons` proposes "the next 4"; a past lesson nobody removed happened (`lessonHappened`) for past-lesson charging, the Hope queue and payouts — but needs-attention still flags only explicitly marked lessons, because unpaid past lessons are not problems to chase; daily auto-charge and auto-booking paused; `getMyRoles` returns `instructorId`; `tools/remove-unbooked-generated-lessons.ts` one-time cleanup. |
| Student page in three tabs (#158, epic #156) | **Complete** | **Next lessons** (default): one orienting line, the next 4 (`buildNextLessons`, skip/move), one button that books the missing dates then charges the card or, with no card, sends one invoice (`book-and-pay.ts`); Hope students book only. **Settings**: weekly time, at most 5 upcoming lessons to move or delete (a paid one warns), card on file. **Activity**: every lesson newest first, Paid/Invoiced labels, no label on an unpaid past lesson, charge or invoice from its row menu; one table with billing on each lesson (#84); Hope EMA billing. No Mark taught / No-show / Cancel anywhere on the page |
| Students list by day (#159, epic #156) | **Complete** | `StudentsByDay`: one section per weekday from each student's **weekly time** (not booked lessons), earliest first, then "No regular time" and "Inactive"; today marked. Defaults to the signed-in teacher's students (`useRoles().instructorId`), with My students / Everyone's for an admin who teaches. A row opens Next lessons; the row menu is Edit / Delete only. Retired: the MRT `StudentList`, the row-action launchers, `CommitLessonsCard` and `LessonList` (all superseded by the student page tabs) |
| My Week by name (#160, epic #156) | **Complete** | `getMyWeek` attaches `studentId`/`studentName` to the caller's **own** lesson commitments only; the Typical week's own lesson slots come from active weekly times (`withWeeklyTimes`), not inferred recurrence. A lesson block reads by name and links to `/students/{id}?tab=next`. Today tab: no Mark taught / No-show / status chip / "No invoice yet"; the student's name links to Next lessons; recording a payment on a sent invoice and the Venmo QR stay |
| Instruments as a setting (#161, epic #156) | **Complete** | `appConfig/instruments` (default violin, fiddle, guitar, harp) edited on Settings (`InstrumentsConfigCard`), served by the new **`settings` router** (`getInstruments` for Admin + LessonTeacher, `saveInstruments` for Admin). `Instrument` is now a key string. Student create/update and instructor create/update refuse an instrument not offered, except one the record already has. Student form, instructor rate editor and every label read the setting; retired keys still display |
| Lesson Billing hidden (#162, ADR-034) | **Complete** | `/lesson-billing` removed from the nav while automatic charging is paused; the route and code stay (admin-only by URL). Restoring it is in ADR-034's Consequences |
| Pay ahead at the desk (`chargeLessonsNow`) | **Complete** | `planPrepayment` is the one pure planner the screen and the function share |
| Card charges actually reach Square (#99) | **Complete** | Idempotency key is `lc-` + a 64-bit FNV-1a of the charge id, 19 chars against Square's 45 limit; the mock server now enforces the limit too |
| One failed charge no longer aborts the run (#100, #102) | **Complete** | `failed` is a covering status, plus a per-student `try/catch` and a `planningFailed` counter |
| Waive / cancel a failed charge, retry with a re-derived key (#102) | **Complete** | `tryTerminate` accepts `failed`; `squareIdempotencyKeyFor` rescues charges written before #99 |
| Cancelling a lesson reprices its charge (#105) | **Complete** | `releaseLessonFromCharge`, priced by the charge's own average so a rate change cannot reprice a block |
| Invoicing is explicit (#101) | **Complete** | Auto-invoice trigger and the per-student toggle removed; a taught lesson raises one notice offering **Send invoice**, and an invoice counts as billed on both charge paths |
| Commit and charge, one card (#113) | **Complete** | Commit to the next N lessons, move or skip a date in place, then charge the card or send an invoice for the block; `lessonInvoiceLines` is the one description of a lesson line |
| Admin UI for rules, rule assignment, running the job | **Complete** | #107 — rules CRUD on `/lesson-billing`, a `billingRuleId` picker on the student form, and Preview / Run with the counters |
| Manual / voided invoices close in Square | **Complete** | #104: `syncInvoiceToSquare` cancels the Square invoice (Square emails the family). If Square already took money, the invoice is flagged on the Home Inbox. Older invoices: `tools/close-settled-square-invoices.ts` |
| Billing UI correctness batch | **Complete** | #106: the empty-picker charge, honest dialog verbs, a confirmation before stopping a charge, biweekly reading as biweekly, lessons invoiced at the student's price (a missing price has to be typed), progress while a card is linked, no card charge offered for an inactive student, and "paid" kept on a voided invoice |
| Lessons and billing in one table (#84) | **Complete** | `LessonBillingTable` on the Activity tab replaces `LessonActivity` and `BillingTable`. `buildStudentRecordRows` puts each invoice and charge on its lessons: the amount once, on the latest lesson, and the others say "Same charge as Sep 15". Bills with no lesson get a row. The next step is a button on the row, the rest is in its ⋮ menu |
| Every lesson picker knows what is already billed | **Complete** | #110 — the commit card excludes invoiced lessons, and the invoice builder's "Add from lesson" disables a billed row and says what bills it |
| Needs attention answers through `lessonBillingState` | **Complete** | #111 — charges count, and a voided invoice releases its lesson again |

Verified end-to-end in dev against the Square sandbox on 2026-09-23; see
`docs/guides/lesson-billing-manual-test-plan.md`.

## External Dependencies

- [x] Firebase projects created (`maple-and-spruce` prod, `maple-and-spruce-dev` dev)
- [x] Square developer account (production & sandbox credentials configured)
- [x] Etsy developer account (app pending approval)
- [x] Vercel projects (prod + dev with hostname-based routing)
- [x] Dependencies added to package.json (vest, react-query, MUI, etc.)

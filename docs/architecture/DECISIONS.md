# Maple & Spruce - Architecture Decision Records (ADRs)

> Document important technical decisions and their reasoning

---

## ADR-001: Use Next.js App Router

**Status:** Accepted
**Date:** 2025-01-06

### Context
Need a React framework for building the platform.

### Decision
Use Next.js 15 with App Router (already scaffolded in repo).

### Rationale
- Full-stack framework (API routes built-in)
- Server Components reduce client JavaScript
- Great developer experience
- Strong community and documentation
- Vercel deployment is simple

### Consequences
- Locked into React ecosystem
- Some learning curve for App Router patterns
- Server Components have different mental model

---

## ADR-002: Nx Monorepo

**Status:** Accepted
**Date:** 2025-01-06

### Context
Need to manage shared code between apps and packages.

### Decision
Use Nx for monorepo management (already configured).

### Rationale
- Proven at scale (Mountain Sol uses it)
- Great caching for faster builds
- Dependency graph visualization
- Consistent tooling across projects
- Can add more apps later (e.g., mobile)

### Consequences
- Additional complexity vs single app
- Learning curve for Nx commands
- Configuration overhead

---

## ADR-003: Catalog-First Class Browsing

**Status:** Accepted
**Date:** 2025-01-06

### Context
Users need to browse and register for classes. Common patterns are calendar-first or catalog-first.

### Decision
Use catalog-first browsing (browse classes as cards/list, not a calendar view).

### Rationale
- Katie explicitly preferred this approach
- Better for discovery (see what's offered)
- Calendar works for recurring events; classes are more one-off
- Easier to showcase class descriptions and photos
- Can add calendar view later as secondary navigation

### Consequences
- Need good filtering (by date, category, instructor)
- Date/time displayed on each class card
- Calendar view could be added as enhancement later

---

## ADR-004: Firebase Stack for Backend

**Status:** Accepted
**Date:** 2025-01-06

### Context
Need database, authentication, and backend functions. Options: Firebase, Supabase, PlanetScale + Auth0, etc.

### Decision
Use Firebase (Firestore + Firebase Auth + Cloud Functions).

### Rationale
- Proven stack - Mountain Sol platform uses this successfully
- Already familiar with the patterns and tooling
- Firestore works well for document-based data (products, artists, sales)
- Firebase Auth is simple to set up
- Cloud Functions for backend logic
- Good free tier (Spark plan) for starting out
- Scales well when needed

### Alternatives Considered
- **Supabase**: PostgreSQL-based, good but unfamiliar
- **PlanetScale + Auth0**: More complex setup, higher cost

### Consequences
- Firestore's document model requires thinking about data structure upfront
- Cloud Functions cold starts (minor issue)
- Google Cloud ecosystem

---

## ADR-005: Stripe for Payments

**Status:** Superseded by ADR-021 (Square for All Payments)
**Date:** 2025-01-06

### Context
Need payment processing for classes and (later) products.

### Decision
Use Stripe.

### Rationale
- Industry standard, well-documented
- Great developer experience
- Handles PCI compliance
- Supports subscriptions (for future lesson packages)
- Good webhook system
- Works well with Next.js and Firebase

### Alternatives Considered
- **Square Payments**: Would unify with POS, but less developer-friendly
- **PayPal**: Lower developer experience, older patterns
- **Braintree**: Mountain Sol uses this, but Stripe is simpler for new projects

### Consequences
- 2.9% + 30¢ per transaction
- Need to handle webhooks properly
- Separate from Square POS system (if used later)

---

## ADR-006: Repository Pattern for Data Access

**Status:** Accepted
**Date:** 2025-01-06

### Context
Need a pattern for database access that's testable and maintainable.

### Decision
Use Repository Pattern (inspired by Mountain Sol).

### Rationale
- Abstracts Firestore implementation from business logic
- Single place for all queries per entity
- Easy to mock for testing
- Proven pattern from Mountain Sol codebase

### Consequences
- More files/boilerplate
- Need discipline to use repositories consistently
- Worth it for maintainability

---

## ADR-007: Google Material Design

**Status:** Accepted
**Date:** 2025-01-06

### Context
Need a design system/component library for consistent UI.

### Decision
Use Google Material Design as the design language.

### Rationale
- Well-documented design system
- Comprehensive component library available (MUI for React)
- Accessible by default
- Familiar patterns for users
- Good documentation and examples

### Implementation
- Use MUI (Material UI) v5+ for React components
- Customize theme to match brand colors

### Consequences
- Apps will have Material "feel" (can be customized)
- Large dependency (MUI), but tree-shakeable
- Consistent look across all admin and customer interfaces

---

## ADR-008: Brand Color Palette

**Status:** Accepted
**Date:** 2025-01-06

### Context
Need consistent colors across the platform that match the Maple & Spruce brand.

### Decision
Use the earthy color palette from the Webflow marketing site.

### Color Palette
| Name | Hex | Usage |
|------|-----|-------|
| Cream | `#D5D6C8` | Backgrounds, cards |
| Dark Brown | `#4A3728` | Headings, logo, primary text |
| Sage Green | `#6B7B5E` | Buttons, accents, CTAs |
| Warm Gray | `#7A7A6E` | Body text, secondary text |
| White | `#FFFFFF` | Cards, inputs, contrast areas |

### Rationale
- Matches existing Webflow brand site
- Earthy, natural tones fit "folk arts collective" identity
- Good contrast ratios for accessibility
- Warm and inviting feel

### Implementation
- Configure as MUI theme palette
- Primary: Sage Green (`#6B7B5E`)
- Secondary: Dark Brown (`#4A3728`)
- Background: Cream (`#D5D6C8`)

### Consequences
- All UI follows this palette
- Need to verify accessibility contrast ratios
- May need lighter/darker variants for states (hover, disabled)

---

## ADR-009: Square POS for In-Store Sales

**Status:** Accepted
**Date:** 2026-01-16

### Context
Need a point-of-sale system for when the physical store opens. Must support barcode scanning, inventory tracking, and have good API access for integration.

### Decision
Use Square as the POS system.

### Rationale
- Industry standard for small retail
- Robust free tier with inventory management included
- Comprehensive API (Catalog, Inventory, Orders, Webhooks)
- Native Etsy integration (one-way, but helpful)
- Barcode scanning support built-in
- Good developer documentation

### Alternatives Considered
- **Shopify POS**: Good but more expensive, heavier e-commerce focus
- **Clover**: Less developer-friendly API
- **Custom solution**: Too much work, not worth rebuilding POS

### Consequences
- Square becomes catalog/inventory source of truth
- Need to sync product data to Square
- Square Webhooks required for real-time sale detection
- May need Retail Plus plan ($89/mo) for barcode label printing

---

## ADR-010: Hybrid Inventory Architecture (Square + Firestore)

**Status:** Accepted
**Date:** 2026-01-16

### Context
Need to track inventory for consignment business with multiple sales channels (Square POS, Etsy). Square has excellent inventory capabilities but no concept of consignment, artist attribution, or commission splits. Building everything custom in Firestore would duplicate Square's well-built inventory features.

### Decision
Use a hybrid architecture:
- **Square** owns product catalog (name, price, images) and inventory quantities
- **Firestore** owns consignment relationships (artists, commissions, payouts) and sales attribution

Firestore `Product` records are **linking records** that store:
- External IDs (`squareItemId`, `etsyListingId`)
- Artist relationship (`artistId`)
- Commission override (`customCommissionRate`)
- Cached display data (synced from Square)

### Rationale
1. **Don't rebuild what Square does well** - POS, inventory states, barcode scanning, real-time sync
2. **Square can't model consignment** - No artist profiles, commission splits, or payout tracking
3. **Firestore handles business logic** - Artist attribution, commission calculation, payout generation
4. **Single linking record** - One place to find a product's Square ID, Etsy ID, and artist
5. **Audit trail in Firestore** - InventoryMovement collection provides immutable event log for reconciliation

### Alternatives Considered

**Option A: Square as sole source of truth**
- Store artistId/commission in Square custom attributes
- Rejected: 10 hidden attribute limit, no artist profiles, commission logic still needed

**Option B: Firestore as sole source of truth**
- Mirror all Square data, treat Square as "dumb" POS
- Rejected: Duplicates Square's excellent inventory tracking, more sync complexity

**Option C: Third-party inventory tool (Trunk, SKUPlugs)**
- Let them handle Square↔Etsy sync
- Rejected: No consignment model, less control, ongoing cost

### Data Ownership

| Data | Owner | Sync Direction |
|------|-------|----------------|
| Product name, description, price, images | Square | Square → Firestore (cache) |
| Quantity, inventory states | Square | Square → Firestore (cache) |
| SKU | Square | Generated on create |
| Artist profiles | Firestore | N/A |
| Product-artist link | Firestore | N/A |
| Commission rates | Firestore | N/A |
| Sales records | Firestore | Square/Etsy → Firestore |
| Payouts | Firestore | N/A |
| Sync conflicts | Firestore | N/A |

### Consequences

**Easier:**
- Leverage Square's POS and inventory features without rebuilding
- Clear separation: Square = retail operations, Firestore = business logic
- Day-to-day inventory management can happen in Square Dashboard
- Audit trail enables reconciliation and debugging

**Harder:**
- Two systems to keep in sync
- Must handle Square webhook events correctly
- Cached data in Firestore could become stale
- Need to coordinate creates/updates across systems

---

## ADR-011: Immutable Inventory Event Log

**Status:** Accepted
**Date:** 2026-01-16

### Context
Need to track inventory changes for auditing, reconciliation, and debugging sync issues. Mutable quantity field alone doesn't explain how we got to current state.

### Decision
Create an `InventoryMovement` collection in Firestore that records every inventory change as an immutable event.

Each movement records:
- Product ID
- Movement type (sale, return, restock, adjustment, damaged, initial)
- Quantity change (+/-)
- Quantity before and after (snapshots)
- Source (manual, etsy, square, system)
- External reference (order ID, etc.)
- Timestamp and performer

### Rationale
- **Audit trail** - Know exactly what happened and when
- **Reconciliation** - Sum of movements should equal current quantity
- **Debugging** - Trace sync issues back to source
- **Event sourcing lite** - Can replay history if needed

### Consequences
- More storage (one document per change)
- Must remember to create movement when changing quantity
- Enables powerful reporting and debugging
- Background function can verify data integrity

---

## ADR-012: Sync Conflict Detection and Manual Resolution

**Status:** Accepted
**Date:** 2026-01-16

### Context
With bidirectional sync between inventory app, Square, and Etsy, conflicts are inevitable. Examples: someone edits price in Etsy directly, Square and Firestore quantities drift, unexpected sale on one channel.

### Decision
- Detect conflicts during sync operations
- Store conflicts in `SyncConflict` collection with snapshots of both states
- Surface pending conflicts in admin UI dashboard
- Provide resolution actions: use local, use external, manual fix, ignore
- Do NOT auto-resolve - always let admin decide

### Rationale
- Auto-resolution could cause data loss or incorrect inventory
- Admin knows context (e.g., "I intentionally set different prices")
- Snapshot at detection time preserves evidence
- Ignore option for known acceptable differences

### Consequences
- Admin must periodically review conflicts
- UI needed to display and resolve conflicts
- Better data integrity than silent auto-resolution
- Clear audit trail of what was wrong and how it was fixed

---

## ADR-013: Square Cache Synchronization Strategy

**Status:** Accepted
**Date:** 2026-01-18

### Context
The Product record in Firestore stores cached data from Square (name, price, quantity, SKU) for fast reads without API calls. Need a strategy for keeping this cache fresh while balancing complexity, cost, and real-time requirements.

### Decision
Use a three-pronged synchronization strategy:

1. **Webhooks (Real-time)** - Primary mechanism for critical changes
2. **Lazy Refresh (On-demand)** - Refresh stale cache when product is accessed
3. **Periodic Sync (Safety net)** - Nightly batch sync catches anything missed

### Implementation Details

**Webhooks:**
- Subscribe to `inventory.count.updated` for quantity changes
- Subscribe to `catalog.version.updated` for price/name changes
- Webhook handler updates Firestore cache and `syncedAt` timestamp
- Create Sale record when inventory decreases (for artist attribution)

**Lazy Refresh:**
- On product read, check if `squareCache.syncedAt` is older than threshold (5 minutes)
- If stale, fetch fresh data from Square API before returning
- Update cache in Firestore asynchronously
- Configurable threshold via `CACHE_STALE_THRESHOLD_MS`

**Periodic Sync:**
- Scheduled Cloud Function runs nightly
- Batch fetches all products from Square Catalog API
- Compares with Firestore cache, updates differences
- Logs discrepancies for review
- Acts as safety net for missed webhooks

### Data Structure

```typescript
interface Product {
  // ... owned fields ...

  squareCache: {
    name: string;
    description?: string;
    priceCents: number;
    quantity: number;
    sku: string;
    imageUrl?: string;
    syncedAt: Date;  // When cache was last refreshed
  };
}
```

### Rationale

**Why not just webhooks?**
- Webhooks can fail (network issues, function errors)
- Square has retry limits
- Need a fallback mechanism

**Why not just polling?**
- Real-time matters for sales (artist attribution)
- Polling is wasteful for infrequent changes
- Higher API costs

**Why not just lazy refresh?**
- First user after long gap gets slow response
- Some products may never be accessed

**Combined approach gives:**
- Real-time for sales and critical changes
- Good read performance (usually hit cache)
- Self-healing (periodic sync catches drift)
- No single point of failure

### Consequences

**Benefits:**
- Fast reads (usually from cache)
- Real-time sale detection for payouts
- Self-correcting system
- Clear visibility into cache freshness via `syncedAt`

**Complexity:**
- Three sync paths to implement and maintain
- Need to handle partial failures (webhook success, Firestore update fails)
- Must ensure idempotency (same update applied twice = no harm)

**Cost:**
- Webhook processing (pay per invocation)
- Periodic sync API calls (but batched, once daily)
- Lazy refresh API calls (but only for stale products)

---

## ADR-014: Storybook for Component Testing

**Status:** Accepted
**Date:** 2026-01-19

### Context
The project needs a component testing and documentation strategy. Current test coverage is minimal (only E2E scaffolding exists). Need a systematic way to test React components, document component variations, and catch visual regressions.

### Decision
Use Storybook 10 with `@storybook/nextjs` framework and `@storybook/addon-a11y` for accessibility testing, plus Chromatic for visual regression testing in CI.

### Rationale
- **Visual documentation** - Storybook provides living documentation of all components
- **Accessibility** - Built-in a11y addon catches WCAG issues automatically
- **Chromatic integration** - Visual regression testing in PR reviews
- **Next.js support** - `@storybook/nextjs` handles Next.js-specific features (App Router, image optimization)
- **Nx integration** - `@nx/storybook` provides seamless build targets
- **Industry standard** - Widely adopted, excellent documentation, strong ecosystem

### Alternatives Considered
- **Jest + React Testing Library only** - Good for unit tests but no visual documentation
- **Playwright component testing** - New, less mature ecosystem
- **Ladle** - Simpler alternative but fewer features and community support

### Consequences
**Easier:**
- Component variations documented visually
- Accessibility issues caught early
- Visual regressions detected automatically in PRs
- New developers can explore components quickly

**Harder:**
- Additional dependencies (~50MB)
- Stories must be maintained alongside components
- Chromatic free tier limited to 5,000 snapshots/month
- Components using Firebase hooks need mocking

### Implementation
- Storybook config: `apps/maple-spruce/.storybook/`
- Mock fixtures: `apps/maple-spruce/.storybook/fixtures/`
- CI workflow: `.github/workflows/chromatic.yml`
- Vercel deployment: Separate project for Storybook hosting

---

## ADR-015: Preact Signals for Form State Management

**Status:** Implemented
**Date:** 2026-01-19
**Updated:** 2026-01-21

### Context
Complex forms (like ProductForm) currently use multiple `useState` calls, manual dependency tracking in `useMemo`, and explicit error clearing logic. Mountain Sol is adopting Angular signals for state management to simplify logic and ensure correctness. Need an equivalent pattern for the React/Next.js stack.

### Decision
Adopt [Preact Signals](https://github.com/preactjs/signals) (`@preact/signals-react`) for form state management. All form components now use signals.

**Migration completed:** All forms (ArtistForm, CategoryForm, ProductForm) have been migrated to signals and the old useState-based implementations have been removed.

Key patterns:
- **`signal(value)`** - Replaces `useState` for form fields
- **`computed(fn)`** - Replaces `useMemo` with automatic dependency tracking
- **`effect(fn)`** - Replaces `useEffect` with automatic cleanup
- **`batch(fn)`** - Groups multiple updates for single re-render

### Rationale
1. **Automatic dependency tracking** - No manual dependency arrays to maintain
2. **Fine-grained reactivity** - Each field updates independently (fewer re-renders)
3. **Cleaner validation** - Vest + computed signals = always-current validation state
4. **Mountain Sol alignment** - Same conceptual model as Angular signals enables knowledge sharing
5. **Minimal bundle impact** - ~2KB gzipped
6. **React 19 compatible** - Confirmed working with React 19 and the React Compiler

### Alternatives Considered
- **Zustand** - Good for global state, but no fine-grained reactivity
- **Jotai** - Similar atomic model, but more complex atom composition
- **React Hook Form** - Form-specific, doesn't address derived state patterns
- **XState** - Too heavyweight for form state

### Consequences

**Easier:**
- Validation always reflects current state (no stale errors)
- No need to manually clear errors on field change
- Derived values (isValid, errors) update automatically
- Simpler mental model - state flows naturally

**Harder:**
- New pattern for team to learn
- Must use `.value` to read/write (easy to forget)
- Signals shouldn't be destructured (breaks reactivity)
- Mixing signals and regular state can be confusing

### Implementation
- Library: `libs/react/signals/` - Re-exports with project utilities
- Pilot: `ProductFormSignals.tsx` - Side-by-side with original
- Docs: `SIGNALS-ADOPTION-PLAN.md`, `SIGNALS-MIGRATION-GUIDE.md`
- Next: Evaluate after pilot, expand to other forms if successful

### Migration Strategy
1. Create new signal-based component alongside existing
2. Swap in page when ready
3. Keep original until confidence is high
4. Delete original after validation period

---

## ADR-016: Webflow Integration Strategy

**Status:** Accepted
**Date:** 2026-01-20

### Context
Phase 2 of Maple & Spruce focuses on building the public website. Need to integrate admin-managed data (artists, products) with the public-facing Webflow site while giving Katie full design control.

### Decision
Use **CMS Collection Sync** - push data from Firebase to Webflow CMS collections via Cloud Functions. One-way sync (Firebase → Webflow) with Webflow-only presentation fields allowed.

### Rationale
1. **Design Control** - Katie can design artist cards, layouts using native Webflow tools
2. **SEO & Performance** - Content is in Webflow CMS, indexable and fast-loading
3. **Separation of Concerns** - Admin app owns data, Webflow owns presentation
4. **Future Flexibility** - Can add embedded components later for dynamic features

### Alternatives Considered
- **Embedded Components (iframe/custom code)** - Real-time but less design control, SEO issues
- **Two-way sync** - More complex, requires conflict resolution

### Consequences
**Easier:**
- Full design control in Webflow
- SEO-optimized content
- Fast page loads
- Scalable pattern for future content types

**Harder:**
- Sync delay (seconds to minutes) between admin changes and public site
- Additional infrastructure to maintain (sync functions)
- Webflow API rate limits (60/min, 1000/hr)

### Implementation Details
- Authentication: Webflow Site Token stored in Firebase secrets
- SDK: `webflow-api` v3.2.1
- Images: Firebase Storage URLs referenced directly (Webflow caches them)
- Trigger: Firestore document changes fire Cloud Functions

See full details: [ADR-016 Full Document](decisions/ADR-016-webflow-integration-strategy.md)

---

## ADR-017: Cloud Function Unit Testing with Mocked Dependencies

**Status:** Accepted
**Date:** 2026-01-25

### Context
Cloud Functions interact with external services (Square, Firestore) making them seem difficult to test. The original testing plan stated "Repository tests require Firebase mocking complexity" and "mocking Square SDK is complex."

### Decision
Use Vitest's `vi.hoisted()` and `vi.mock()` patterns to mock dependencies at the module level. This enables comprehensive unit testing of Cloud Functions without Firebase emulators or real API calls.

### Implementation
```typescript
// Define mocks using vi.hoisted so they're available in vi.mock factory
const mocks = vi.hoisted(() => ({
  findAll: vi.fn(),
  create: vi.fn(),
}));

// Mock at module level
vi.mock('@maple/firebase/database', () => ({
  ProductRepository: {
    findAll: mocks.findAll,
    create: mocks.create,
  },
}));

// Mock Square SDK similarly
vi.mock('@maple/firebase/square', () => ({
  Square: vi.fn().mockImplementation(() => ({
    catalogService: { listItems: mocks.catalogListItems },
    inventoryService: { getCounts: mocks.inventoryGetCounts },
  })),
}));
```

### Rationale
1. **Not actually complex** - Same pattern used for repository tests works for Square SDK
2. **Fast execution** - No emulators or network calls
3. **Focused testing** - Test business logic in isolation
4. **Already proven** - `auth.utility.spec.ts` and `product.repository.spec.ts` use this pattern

### Test Coverage Achieved
- SyncConflictRepository: 14 tests
- Webhook handler: 10 tests
- Detection logic: 13 tests
- All validation suites: 139+ tests

### Consequences
**Easier:**
- Unit test any Cloud Function logic
- Fast CI runs (no emulator startup)
- Test edge cases and error paths easily

**Harder:**
- Mocks must be maintained when APIs change
- Integration testing still needs emulators (deferred)

---

## ADR-018: Sync Conflict History Preservation

**Status:** Accepted
**Date:** 2026-01-25

### Context
The initial sync conflict implementation would update existing pending conflicts when the same issue was detected again. This loses historical data about when conflicts were first detected and how they evolved.

### Decision
Always create new conflict records. Only check for existing **pending** conflicts to prevent duplicates. Resolved conflicts are preserved as history.

### Behavior
- Detection finds quantity mismatch → Creates new conflict
- Detection runs again, same mismatch exists, conflict still pending → Skip (already pending)
- Admin resolves conflict → Marked as resolved (preserved)
- Detection runs again, mismatch recurs → Creates NEW conflict (history preserved)

### Rationale
1. **Audit trail** - Full history of when conflicts occurred and how resolved
2. **Pattern detection** - Can identify recurring issues with specific products
3. **Simple logic** - Only need to check for pending conflicts, not update state
4. **Expected low volume** - Webhook-based sync handles most updates; conflicts are edge cases

### Consequences
**Easier:**
- Debug recurring sync issues
- Understand resolution patterns over time
- Simple detection logic (create if no pending)

**Harder:**
- Conflict table grows over time (but expected low volume)
- May need pagination for history view (implemented)

---

## ADR-019: Storybook Interaction Testing Patterns

**Status:** Accepted
**Date:** 2026-01-25

### Context
Storybook interaction tests were failing in CI for components that use MUI Dialog (and other portal-based components). The tests couldn't find dialog buttons because:
1. MUI Dialog renders content in a portal at `document.body`, not inside the story's canvas element
2. Using `within(canvasElement)` only queries within the story container, missing portal content
3. DataGrid tables with multiple rows have multiple buttons with the same role/name

### Decision
Adopt these patterns for Storybook interaction tests:

**For portal-based components (Dialog, Modal, Popover, Menu):**
```typescript
import { screen, waitFor } from 'storybook/test';

play: async () => {
  // Wait for portal content to render
  await waitFor(() => {
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  // Query using screen (whole document), not canvas
  const button = screen.getByRole('button', { name: /submit/i });
}
```

**For tables/lists with multiple similar elements:**
```typescript
play: async ({ canvasElement }) => {
  const canvas = within(canvasElement);

  // Use getAllByRole and select specific element
  const buttons = canvas.getAllByRole('button', { name: /resolve/i });
  expect(buttons.length).toBeGreaterThan(0);
  await userEvent.click(buttons[0]); // Click first one
}
```

### Rationale
- `screen` queries the entire document, including portal content
- `waitFor` ensures async portal rendering is complete before querying
- `getAllByRole` handles multiple matching elements gracefully
- These patterns work consistently in both local and CI environments

### Consequences
- Need to import `screen` and `waitFor` from `storybook/test`
- Must choose appropriate query method based on component type
- Tests are more explicit about what they're querying

---

## ADR-020: Payee Interface for Shared Payment Abstractions

**Status:** Accepted
**Date:** 2026-01-25

### Context
Phase 3 introduces Instructors who need to be paid for teaching classes. Artists already have payment-related fields (commission rates, payout tracking). Initially considered two approaches:
1. Add an `isInstructor` flag to Artist
2. Create separate Instructor entity with shared payment interface

### Decision
Use **composition over inheritance** - create a `Payee` interface that both Artist and Instructor implement independently.

```typescript
interface Payee {
  id: string;
  name: string;
  email: string;
  payRate?: number;
  payRateType?: 'hourly' | 'flat' | 'percentage';
}

// Artist implements Payee (for consignment payouts)
interface Artist extends Payee {
  bio?: string;
  imageUrl?: string;
  commissionRate: number; // Artist-specific
}

// Instructor implements Payee (for class payments)
interface Instructor extends Payee {
  bio?: string;
  photoUrl?: string;
  specialties: string[];  // Instructor-specific
}
```

### Rationale
1. **Separation of concerns** - Artists and Instructors have different business contexts
2. **Type safety** - TypeScript discriminated unions prevent mixing up entity types
3. **Flexibility** - A person could be both an Artist AND an Instructor (different records)
4. **Cleaner domain model** - No optional fields or type guards throughout codebase
5. **Independent evolution** - Artist payment logic (commission %) differs from Instructor (hourly/flat rate)

### Alternatives Considered
- **Artist.isInstructor flag** - Would require optional instructor-specific fields, type guards everywhere, and tight coupling
- **Single "Person" entity** - Too generic, loses domain specificity
- **Inheritance (Instructor extends Artist)** - Wrong semantic relationship

### Consequences
**Easier:**
- Clean separation in database (separate collections)
- Type-safe code throughout
- Independent CRUD operations
- Future: shared payout generation from Payee interface

**Harder:**
- If same person is both Artist and Instructor, two records exist (intentional)
- Need to implement Payee-aware utilities separately for each type

---

## ADR-021: Square for All Payments (Supersedes ADR-005)

**Status:** Accepted (supersedes ADR-005)
**Date:** 2026-01-25

### Context
ADR-005 originally chose Stripe for payments. Since then, Square has been integrated as the POS system (ADR-009). Using two payment processors (Stripe for online, Square for in-store) would create:
- Two sets of transaction records to reconcile
- Two sets of webhook handlers to maintain
- Complexity in financial reporting

### Decision
Use **Square for all payments**, including future class registrations. This supersedes ADR-005.

### Rationale
1. **Single source of truth** - All transactions in Square
2. **Unified reporting** - Square Dashboard shows all revenue
3. **Simpler integration** - Already have Square SDK integrated
4. **PCI compliance** - Square handles it for both in-store and online
5. **Cost neutral** - Similar transaction fees (2.9% + 30¢)

### Square Payment Features Used
- **Square Checkout** - For online class registration payments
- **Square Terminal** - For in-store transactions
- **Square Orders API** - Unified order management
- **Square Webhooks** - Already handling inventory; extend to orders

### Consequences
**Easier:**
- One payment processor to manage
- Unified transaction history
- Existing webhook infrastructure reusable
- Simpler financial reconciliation

**Harder:**
- Square Checkout has less customization than Stripe Elements
- Locked into Square ecosystem
- If Square relationship ends, need to migrate everything

### Migration Path
No migration needed - Stripe was never implemented. Simply proceed with Square for Phase 3c (Registration payments).

---

## ADR-022: Catalog-First Class Browsing

**Status:** Accepted
**Date:** 2026-01-25

### Context
Users need to browse and register for classes. Common patterns:
1. **Calendar-first** - View a calendar, click dates to see classes
2. **Catalog-first** - Browse class cards/list, filter by category/date/instructor

### Decision
Use **catalog-first browsing** for the public-facing class discovery experience.

### Rationale
1. **Katie's preference** - Explicitly requested during requirements gathering
2. **Better for discovery** - Users see what's offered without knowing dates
3. **Class types vary** - One-off workshops, multi-session series, recurring classes
4. **Photos matter** - Class photos and descriptions are selling points
5. **SEO-friendly** - Class pages are indexable content

### Implementation
- Public `/classes` page with filter toolbar
- Filters: category, instructor, upcoming/all, skill level
- Class cards show: image, title, instructor, date/time, price, spots available
- Future: Webflow CMS sync for public-facing class pages

### Calendar View (Deferred)
A calendar view could be added later as a secondary navigation option, but is not the primary browsing experience.

### Consequences
**Easier:**
- Rich class presentations with photos and descriptions
- Flexible filtering matches how users think ("pottery classes" not "Tuesday classes")
- Works well for varying class formats

**Harder:**
- Users can't see schedule density at a glance
- Multi-session classes need clear date display
- May need calendar view for power users later

---

## ADR-023: Anonymous Public Registration with Square Web Payments

**Status:** Accepted
**Date:** 2026-02-03

### Context
Phase 3c adds online class registration. Customers need to browse classes and pay to register. Key design questions:
1. Should customers need Firebase Auth accounts to register?
2. How to prevent overbooking (race conditions on capacity)?
3. How to handle the payment flow (redirect vs embedded)?
4. How to support discount codes?

### Decision
Use **anonymous public registration** with embedded Square Web Payments SDK. No Firebase Auth required for customers.

**Registration flow:**
1. Customer browses `/register` (public, no auth)
2. Selects a class, fills in name/email/phone, optionally applies discount code
3. Square Web Payments SDK tokenizes card details (nonce) client-side
4. `createRegistration` Cloud Function (public) receives nonce and processes payment
5. Firestore transaction atomically checks capacity + reserves spot
6. Square `payments.create()` charges the card using the nonce
7. On success: registration confirmed, confirmation email queued
8. On payment failure: registration cancelled, spot freed

**Discount system:** Three types using discriminated unions:
- `percent` - percentage off (e.g., 10%)
- `amount` - fixed dollar amount off (e.g., $5)
- `amount_before_date` - early bird pricing (fixed amount before cutoff date)

### Rationale
1. **No auth barrier** - Requiring account creation reduces conversion for one-time class registrants
2. **Firestore transactions** - Atomic capacity check prevents double-booking race conditions
3. **Embedded card form** - Square Web Payments SDK keeps customers on-site (vs redirect to Square Checkout)
4. **Server-side payment** - Nonce-based flow means card details never touch our server
5. **Email-based identification** - Customers identified by email, no account needed
6. **Discriminated unions for discounts** - Type-safe, extensible, and each variant can have different validation rules

### Alternatives Considered
- **Firebase Auth for customers** - Higher friction, unnecessary for single-purchase flow
- **Square Checkout (redirect)** - Simpler but takes customer off-site, less brand control
- **Stripe Elements** - Would require second payment processor (see ADR-021)
- **Optimistic capacity (no transaction)** - Risk of overselling popular classes

### Consequences
**Easier:**
- Zero-friction registration (no account creation)
- Consistent with Square ecosystem (ADR-021)
- Atomic capacity management prevents overselling
- Extensible discount system for promotions

**Harder:**
- No customer portal (can't view/manage registrations without admin help)
- Email is sole identifier (typos = lost registrations)
- Square Web Payments SDK adds client-side dependency (~50KB)
- Future: may need customer accounts for recurring registrants

---

## ADR-024: Next.js 16 Migration

**Status:** Accepted
**Date:** 2026-02-03

### Context
npm audit flagged high-severity vulnerabilities in Next.js 15.5.x (GHSA-9g9p, GHSA-5f7q, GHSA-h25m). The fixes require Next.js 16.x which is a major version bump.

### Decision
Migrate from Next.js 15.5.11 to 16.1.6 via `nx migrate`. Also added npm `overrides` for `fast-xml-parser: ^5.3.4` to resolve a high-severity vulnerability in the firebase-admin dependency chain.

### Rationale
1. **Security** - Resolves all high-severity npm audit findings
2. **Low risk** - Next.js 16 is a semver-major but the actual breaking changes are minimal for our usage (App Router, client components)
3. **CI compliance** - Security audit step now passes without workarounds

### Consequences
- All high-severity vulnerabilities resolved
- Only 7 low-severity `elliptic` issues remain (no upstream fix available)
- `npm audit --audit-level=high` exits cleanly

---

## Template for New Decisions

```markdown
## ADR-025: Open Web Calendar for Public Calendar Display

**Status:** Accepted
**Date:** 2026-03-23

### Context
The calendar system (Phase 4.5) produces ICS feeds served via Firebase Hosting (`/calendar/classes.ics`, `/calendar/events.ics`, etc.). We need a way to display these feeds as an interactive calendar on the public Webflow marketing site. The admin app (`maple-spruce`) is not the right place for a public-facing calendar page.

### Decision
Use [Open Web Calendar](https://github.com/niccokunzmann/open-web-calendar) — an open-source calendar widget that consumes ICS feed URLs — self-hosted on Vercel. Embed it in Webflow via an iframe in an Embed element.

### Rationale
- **ICS-native:** Directly consumes our existing ICS feed URLs with no intermediary sync step. Feeds are fetched server-side, avoiding CORS issues.
- **Self-hosted on Vercel:** No dependency on a third-party hosted service. We control uptime and can fork if needed.
- **Customizable:** Supports custom CSS, multiple skins, configurable views (month/week/day/agenda), timezone, and per-calendar-source color coding.
- **Free and open source:** GPL-2.0. EU-funded (NLnet/NGI0 Core Fund 2024-2025). No subscription fees.
- **Simple Webflow integration:** Single iframe embed — no custom JavaScript, no build step.

### Alternatives Considered
- **Tockify** ($8/mo): Polished design, but does not support subscribing to arbitrary external ICS feed URLs. Only syncs from Google Calendar.
- **Event Calendar App** ($39/mo): Supports live ICS sync, but expensive for what we need and adds a paid dependency.
- **Elfsight** ($5/mo): Unclear ICS URL support. Free tier limited to ~200 views/month — too restrictive with ads running.
- **Google Calendar embed** (free): Can subscribe to ICS feeds, but refreshes only every 12-24 hours. Generic/dated design, not customizable.
- **FullCalendar in admin app** (free): Maximum flexibility, but hosting a public page inside the admin app is architecturally wrong. Would require maintaining a separate build/deploy for public visitors.

### Consequences
- Calendar display depends on a modestly-sized open-source project (solo maintainer, 315 stars), but self-hosting on Vercel and GPL licensing mitigate abandonment risk.
- Design customization requires CSS work rather than a visual editor.
- Calendar widget lives outside the Nx monorepo (separate Vercel deployment), which is intentional — it's a standalone display layer consuming our ICS API.

---

## ADR-026: Firebase Codebases Split for Cold Start Optimization

**Status:** Accepted
**Date:** 2026-03-24

### Context
All 67 Cloud Functions shared a single Firebase codebase (`maple-functions`) with one auto-generated `package.json`. Every cold start loaded all dependencies — Square SDK (~800KB), Webflow API, ical-generator, timezone data — even for simple CRUD reads that only needed firebase-admin. Cold start times were unnecessarily high for all functions.

### Decision
Split functions into 4 Firebase codebases, each with its own Nx app project, entry point, and auto-generated dependency list:

- **maple-core** (`apps/functions/`): ~52 CRUD/admin functions. No heavy third-party deps.
- **maple-calendar** (`apps/functions-calendar/`): 6 ICS feed functions. Only ical-generator + timezone deps.
- **maple-square** (`apps/functions-square/`): 8 functions. Only Square SDK.
- **maple-sync** (`apps/functions-sync/`): 1 function. Only webflow-api.

Additionally, per-function runtime options (`minInstances`, `concurrency`, `memory`) are configured via `FunctionBuilder.withOptions()`.

### Rationale
- **Nx `generatePackageJson: true`** automatically scopes dependencies per build. Each codebase's `dist/` only includes the packages it actually imports.
- **Firebase codebases** deploy independently — each gets its own Cloud Run service with its own cold start characteristics.
- **CI/CD** uses `function-codebases.json` mapping to determine which codebase to build/deploy when a function library changes.
- **`minInstances: 1`** on public-facing endpoints eliminates cold starts entirely for the most latency-sensitive paths.

### Alternatives Considered
- **Lazy loading via dynamic `import()`**: Would reduce per-function init time but doesn't solve the shared `package.json` problem. All deps still get installed.
- **`thirdParty: true`** (bundle everything including node_modules): Enables tree-shaking but risky with native bindings. Complementary but not sufficient alone.
- **Single codebase with manual package.json**: Error-prone and doesn't leverage Nx's dependency detection.

### Consequences
- Adding a new function now requires choosing the correct codebase and updating `function-codebases.json` (if not maple-core).
- CI/CD builds only affected codebases rather than all functions.
- First deploy after the split requires manually deleting the old function names from the previous `maple-functions` codebase.
- `minInstances: 1` adds a small ongoing cost (~$0.11/day per 512MB warm instance).

---

## ADR-027: Integration Testing with Firebase Emulators

**Status:** Accepted
**Date:** 2026-03-30

### Context
Unit tests mock repositories and external services (ADR-017), which validates business logic in isolation but misses integration issues. We discovered two bugs that only manifest when functions run against real Firebase services: `preferRest: true` breaks Firestore in the emulator (REST transport tries OAuth), and a blanket `path-to-regexp` override prevents Express 4 from starting in the functions emulator. These classes of bugs cannot be caught by mocked unit tests.

### Decision
Create a dedicated Nx app (`apps/functions-integration-tests/`) that tests Cloud Functions against the Firebase local emulator suite (auth, firestore, functions). Tests use Vitest with `globals: true`, run sequentially against shared emulator state, and are excluded from the root `vitest run` used for unit tests. CI runs them in a separate job with Java 21 (required by the Firestore emulator).

### Rationale
- Catches config and integration bugs that mocked tests miss
- Emulator REST APIs provide clean setup/teardown without SDK dependencies
- Separate Nx app keeps integration tests isolated from fast unit test feedback loop
- Modeled after the Mountain Sol platform's proven integration test setup

### Alternatives Considered
- **Unit tests only**: Faster but missed real integration bugs (preferRest, path-to-regexp)
- **E2E tests on staging**: Slower, costs money, flaky due to network
- **Firebase Test SDK (`@firebase/rules-unit-testing`)**: Only tests security rules, not Cloud Function logic

### Consequences
- CI pipeline gains an additional job (~1-2 min with emulator startup)
- Developers need Java installed locally to run integration tests
- New test fixtures must be maintained alongside domain type changes
- `firebase.json` now configures auth (9099) and firestore (8080) emulator ports

---

## ADR-028: Plain RBAC with Firestore Role Docs (not custom claims, ABAC, or ReBAC)

**Status:** Accepted
**Date:** 2026-07-16

### Context
The portal needs scoped access for more kinds of staff: Stephanie manages only Music Together, Nathan is a clerk (store/POS/registrations) *and* a lesson teacher, and future lesson teachers should read all lessons but mutate only their own. Access was binary admin (`admins/{uid}` doc existence). Researched RBAC vs ABAC vs ReBAC/Zanzibar (OpenFGA, SpiceDB) vs policy libraries (Cedar, Casbin) vs SaaS authz, and Firestore role docs vs Firebase custom claims, grounded in this codebase (epic #49).

### Decision
Plain RBAC: a `Role` enum (`admin`, `mt-teacher`, `clerk`, `lesson-teacher`), a `userRoles/{uid}` Firestore doc holding a roles array (multi-role, any-of checks via `requiringRole([...])`), with `admins/{uid}` remaining authoritative for admin. The one record-level rule — lesson teachers mutate only their own lessons — is an ownership predicate (`assertOwnerOrAdmin`-style helper) layered on the role gate, not a new authorization model. Client role state comes from a single `getMyRoles` callable via `RolesProvider`; nav filtering is UX only, enforcement is server-side per function.

### Rationale
- ~4 stable roles mapping 1:1 to job functions, <10 users, single tenant: the textbook RBAC profile
- One enforcement point (the callable FunctionBuilder) — the roles check lands in one file and is trivially testable
- **Custom claims' main benefit is moot here**: the client has zero direct Firestore reads (all data flows through callables; `firestore.rules` is deny-all), so there is no rules integration to gain. The doc gives instant revocation (claims lag up to ~1h on token TTL), console visibility, and is cost-neutral (the per-invocation `admins/{uid}` read already existed)
- An ownership check is one foreign-key comparison; a relationship store (ReBAC) or policy DSL (ABAC/Cedar) to express one `if` is pure overhead

### Alternatives Considered
- **Firebase custom claims**: zero-read checks, but stale up to a token refresh, invisible in the console, and needs sync plumbing; its rules-integration advantage doesn't apply to this architecture
- **ReBAC / Zanzibar (OpenFGA, SpiceDB)**: built for per-object sharing graphs; requires a sidecar service and tuple sync — operational cost far exceeds benefit at this scale
- **ABAC / policy libraries (Cedar, Casbin, Oso)**: no context/time/tenant conditions exist to express; adds a second language to review
- **SaaS authz (Permit.io, AWS Verified Permissions)**: external dependency + latency in the hot path of cold-start-sensitive callables

### Consequences
- Scoping a function to roles is a one-line `requiringRole([...])` change (legacy #615)
- Phase-2 lesson ownership needs a teacher↔uid link on the instructor record (legacy #616)
- A CI analyzer should assert every exported callable declares a role or sits on an explicit public allowlist (legacy #620)
- Revisit if: >8–10 roles / one-off permission combos (→ policy library), per-resource grants or customer-scoped logins (→ ReBAC), multi-tenancy, or the client regains direct Firestore reads (→ reopen custom claims)

---

## ADR-029: Domain Routers — One HTTP Function per (Domain × Codebase), not per Endpoint

**Status:** Accepted
**Date:** 2026-08-02

### Context
We deploy **215 single-purpose functions** (`libs/firebase/maple-functions/*`), nearly all CRUD
endpoints: `getClasses`, `createClass`, `updateClass`, `deleteClass`, `getDiscounts`, … Each is a
separate Cloud Run service with its own revision, health check, deploy write op, and CPU burst.

`deploy_functions_dev` has been failing repeatedly (`Container Healthcheck failed. Quota exceeded
for total allowable CPU per project per region`, under a storm of 429s). Two quota facts, from
[Cloud Run functions quotas](https://docs.cloud.google.com/functions/quotas):

- The gen-2 API **WRITE quota is 60 per 60 seconds and cannot be increased**. At 215 functions a
  full deploy needs ≥4 minutes of pure API writes, permanently.
- "Total CPU allocation" is a **per-minute rate** ("total sum of user-requested CPU across function
  instances over a 1 minute period"), not a standing reservation — which is why the console reads
  ~0.5% at idle while a wide deploy still fails.

Google's own first remedy is *"reduce deployment velocity"*, and it names CI systems deploying many
functions at once as the cause. legacy PR #725 batches the deploy, but that is a mitigation whose cost
grows linearly with function count. Community datapoints put the pain threshold at
[~60 functions, with 150+ taking ~45 minutes to deploy](https://groups.google.com/g/firebase-talk/c/Ym14sCZXHMA);
the [Upcover writeup](https://blog.haroldadmin.com/posts/selective-redeployments-cloud-functions)
hit CLI rate limits at ~60 and had to build batching plus per-function hashing to cope.

Two repo-specific findings materially change the cost/benefit here:

1. **We are already plain HTTP, not `onCall`.** `Functions.endpoint.handle()`
   (`libs/firebase/functions/src/lib/functions.utility.ts`) builds an `onRequest` function and
   hand-rolls CORS, Bearer-token verification, the role gate, Vest validation, uniqueness checks,
   the warmup sentinel, and the `{ data: … }` request/response envelope that makes the client's
   `httpsCallable` work. Consolidation is therefore a **routing** change, not a protocol change —
   the middleware chain already exists and is ours.
2. **The cold-start objection is already paid.** `apps/functions/src/index.ts` top-level re-exports
   all ~165 core functions, so every maple-core container already evaluates every core function
   module at cold start. This is the known Firebase failure mode — [when all functions share a
   single index, every cold start loads every function's dependencies](https://github.com/hursey013/better-firebase-functions).
   Grouping endpoints into a router does not add bundle weight we aren't already carrying.

### Decision
Group endpoints into **domain routers**: one `onRequest` function per (domain × codebase), with an
Express `Router` dispatching to the existing handlers. Firebase explicitly supports this — the
HTTPS function interface accepts `(req, res) => void`, which `express.Router`/`Application`
satisfy, and [Firebase Hosting's docs](https://firebase.google.com/docs/hosting/functions) note
that with Express routing "the function name is added as a prefix to the URL paths in the app you
define."

The existing `FunctionBuilder` chain (auth → role → validation → uniqueness → warmup → envelope)
becomes **per-route router middleware**, unchanged in semantics. Clients migrate from
`httpsCallable(functions, 'name')` to `httpsCallableFromURL(functions, '<routerUrl>/<route>')`,
which preserves the callable envelope and ergonomics.

Target: **215 → ~25 functions.**

**Routers are per (domain × codebase), not per domain.** A codebase is a separate deployable, and
our domains cut across them — Music Together spans all four (core 25, square 4, calendar 2, sync 2),
Craft Club straddles core and square. A "one router per domain" plan cannot work as stated without
first revisiting the codebase split (ADR-026).

### Rationale
- Attacks the actual cause. Batching (legacy #725) makes a 215-function deploy survivable; it cannot make
  it fast, because the 60/60s write quota is a hard floor that scales with function count.
- Cheap in this codebase specifically: the middleware exists, the wire format is already
  `{ data: … }`, and the container already loads the whole codebase.
- **gen-2 concurrency makes fewer, hotter functions better for cold starts, not worse.** With
  `concurrency: 80`, one instance serves many requests; consolidating raises per-function traffic
  and lowers the cold-start hit rate. The v1 intuition ("one instance per request, so keep
  functions small") does not apply.
- Restores an optimization we currently forfeit: firebase-tools' skip-unchanged deploy is gated on
  `!want[id].targetedByOnly` (`release/planner.js`), and *any* `--only` filter — including a bare
  codebase filter — marks every endpoint targeted. Fewer functions means fewer targets regardless.
- Domain-sized routers are the middle of the
  [lambdalith-vs-single-focus](https://urielbitton.substack.com/p/lambdaliths-vs-lambda-single-focus)
  spectrum: they capture the deploy/ops win without the "one crash takes down everything" and
  "everything scales together" failure modes of a single app-wide function.

### Alternatives Considered
- **Raise the quotas.** The write quota is explicitly not increasable, and the CPU quota is a rate
  we breach only during deploys. Worth taking the free CPU bump as a stopgap; it is not a fix.
- **Batching alone (legacy #725).** Shipped, and necessary regardless — but its cost grows linearly and it
  leaves a ≥4-minute write-quota floor in place.
- **A single `{ action, payload }` dispatcher per codebase (4 functions).** Maximal deploy win, but
  every endpoint shares one URL, one log stream, one IAM identity, and one blast radius; every
  change redeploys everything. Too coarse — loses the observability and isolation that make
  incidents debuggable.
- **Lazy exports (`better-firebase-functions` style).** Fixes cold-start module loading, not
  function count or deploy time. Complementary; worth doing separately, not a substitute.
- **Move to Cloud Run services directly.** Larger migration, and we would rebuild the
  auth/validation/secrets ergonomics `FunctionBuilder` already gives us.
- **Do nothing.** Function count only grows with the roadmap; every new endpoint makes the deploy
  slower and the quota breach more likely.

### Consequences
- Deploy write ops drop ~215 → ~25, taking a full deploy under the 60/60s quota in a single batch.
- **Blast radius widens to the domain.** An unhandled crash takes down the instance serving that
  domain's routes, where today it takes down one endpoint. Domain-sized boundaries bound this;
  route handlers must not throw past the middleware's error envelope.
- **Runtime options become per-router.** `memory`, `timeoutSeconds`, `minInstances`, and `secrets`
  are properties of the function, so co-located routes share them. A route needing materially
  different limits stays its own function — that is the documented escape hatch, not a failure.
- Per-route observability must be added deliberately (a route label in logs), since the function
  name no longer identifies the endpoint.
- Client call sites (`libs/react/data/`, the Webflow registration widget) migrate to
  `httpsCallableFromURL`. Old functions stay live until their call sites move.
- Retired functions must be deleted manually (`firebase functions:delete`) — CI does not prune.
- A CI ratchet (`tools/check-function-count.ts`) prevents the count from growing while this is
  in progress.
- Revisit if: a domain's routes diverge sharply in memory/timeout/secret needs, or a router's
  route count makes its cold start measurably worse than the per-endpoint baseline.

---

## ADR-030: Vanity Subdomain Redirects via `vercel.json`, not DNS or Webflow

**Status:** Accepted
**Date:** 2026-08-02

### Context
Marketing wants short, speakable subdomains that land on deep pages of the Webflow site — the
first being `mt.mapleandsprucefolkarts.com` → `/music-together`. These go in Instagram bios, on
printed cards, in QR codes, and as Meta ad destinations, so they must work over **HTTPS** and must
**preserve `?utm_*` query strings** for lead attribution (see `tallyLeadWebhook`, legacy PR #429).

DNS is on Namecheap BasicDNS. The apex and `www` point at Webflow; `business.` already CNAMEs to
Vercel; mail is Google Workspace.

### Decision
Add a host-scoped 301 to the root `vercel.json` on the existing `maple-and-spruce-maple-spruce`
Vercel project, and CNAME the subdomain at Namecheap to that project.

```json
{
  "source": "/((?!\\.well-known).*)",
  "has": [{ "type": "host", "value": "mt.mapleandsprucefolkarts.com" }],
  "destination": "https://mapleandsprucefolkarts.com/music-together",
  "statusCode": 301
}
```

`vercel.json` redirects resolve in Vercel's edge routing phase, **before** the filesystem, the
Next.js app, and any middleware — so the vanity host never touches admin-app code.

### Rationale
- DNS stays at Namecheap; only one CNAME is added per vanity host.
- Free auto-renewing TLS, and Vercel forwards the source query string onto the destination.
- Reuses the Namecheap→Vercel CNAME pattern already proven by `business.`.
- `statusCode: 301` rather than `permanent: true` — Vercel maps `permanent` to a **308**. Google
  treats them alike, but link scrapers and SEO tools handle 301 more predictably, and these are
  marketing links.
- `(?!\.well-known)` keeps ACME challenge paths out of the catch-all so cert issuance and renewal
  are unaffected.
- Scoping with `has: host` means the rule is inert on every other domain on the project, so more
  vanity hosts can be added as sibling entries without colliding.

### Alternatives Considered
- **Namecheap URL Redirect Record.** Two minutes of work, but the service serves no TLS on the
  source host — `https://mt.…` fails with a certificate error, breaking every link written as
  `https://`. It also drops query strings, which silently breaks ad attribution.
- **An extra custom domain on Webflow.** Does not work: subdomains are *exempt* from Webflow's
  default-domain 301 ("Subdomains are not affected by default domains"), so `mt.…` would serve a
  full duplicate copy of the site rather than redirecting. Webflow's own 301 rules are path-only
  and cannot be scoped to a hostname, so the only rule that would reach `/music-together` is
  `/` → `/music-together`, which would break the real homepage.
- **Cloudflare Redirect Rules.** Works well and is the usual recommendation, but requires moving
  nameservers off Namecheap and recreating every record — including Google Workspace MX and the
  SPF/DKIM/DMARC TXTs. Too much blast radius for one vanity link.
- **A separate single-purpose Vercel project.** Isolates the link from admin-app deploys, but needs
  a second project plus its own deploy path. The isolation argument is weaker than it looks: a
  later failed deploy does not take the redirect down, because the last good production deployment
  keeps serving it. Not worth the extra moving part.

### Consequences
- Adding a vanity host is now: one `redirects` entry, one `vercel domains add`, one Namecheap CNAME.
- The rule ships on the admin app's deploy cadence, so a *change* to a vanity redirect waits for a
  successful `deploy_vercel_prod`. Existing redirects keep serving from the last good deployment.
- **Order matters when adding a host:** deploy the redirect rule *before* pointing DNS at Vercel.
  A hostname that resolves to the project without a matching rule serves the admin app instead.
- Webflow remains unaware of these hostnames — they must never be added as Webflow custom domains,
  or the duplicate-content problem above reappears.

---

## ADR-031: A Dedicated `maple-webhooks` Codebase for Timeout-Bound Third-Party Callers

**Status:** Accepted
**Date:** 2026-08-07

### Context
Tally emailed five "Webhooks integration needs attention" reports between 2026-07-30 and
2026-08-06, one per day the newsletter form got a signup, all reading
`timeout of 10000ms exceeded`.

`tallyLeadWebhook` was healthy. Probing prod directly with invalid-signature requests — which
return 401 before a single line of handler logic runs — isolated the cause as cold start, and
showed it is a property of the **codebase**, not the function:

| Codebase | Bundle | Cold | Warm |
|----------|--------|------|------|
| `maple-core` | 488kb | 14.4s | 1.0s |
| `maple-sync` | 301kb | 6.3s | 1.3s |
| `maple-calendar` | 30kb | 3.2s | 1.1s |

A Firebase codebase is one bundle, and every function in it loads the whole entry point on boot,
so a trivial function inherits the boot cost of its 165 heaviest siblings (`checkAdminStatus`
measured 14.8s cold, matching `tallyLeadWebhook`).

Two properties made this silent and total rather than intermittent:

1. The form draws roughly **one signup a day**, so the Cloud Run service was cold for essentially
   every real delivery. This was not a tail-latency problem; it was the common case.
2. **Tally does not retry.** Square's 10s timeout produces a retry storm that eventually succeeds
   (the 2026-05 504 incident); Tally's produces a permanently lost lead that must be resent by
   hand from the events log.

### Decision
Add a fifth Firebase codebase, `maple-webhooks` (`apps/functions-webhooks/`), for endpoints called
by external platforms on a fixed delivery budget, and move `tallyLeadWebhook` into it. Keep its
dependency surface to firebase-functions + crypto + vest — the resulting bundle is 90kb.

Separately, bound every outbound call on such a path with `AbortSignal.timeout(...)`; `fetch` has
no default timeout, so a hung upstream can blow a 10s budget even from a warm instance.

### Rationale
Cold start is the only lever that actually moves here, and bundle size is the only lever on cold
start. Isolation buys ~14.4s → low single digits, with margin against Tally's cutoff and no
recurring cost. It also gives future timeout-bound integrations a correct default home instead of
landing in `maple-core` and quietly inheriting a 14s boot.

### Alternatives Considered
- **`minInstances: 1` on the function** — keeps it warm (~1s) but pays for an idle instance 24/7 to
  serve about one request a day, and every reserved instance counts against the regional
  Total-CPU quota that already constrains deploys (see `global-runtime-options.ts`).
  Rejected as expensive and quota-hostile for a once-daily endpoint.
- **Move it to `maple-calendar` (3.2s) or `maple-sync` (6.3s)** — a three-line change and both fit
  under 10s. Rejected: `maple-sync`'s margin is thin and shrinks as that codebase grows, and
  neither is a defensible home for a lead webhook. The naming lie would outlive the fix.
- **Ack fast and defer the beacons to a Firestore-triggered worker** (the `squareWebhook` →
  `processCatalogSyncRequest` pattern). Rejected: it addresses handler duration, and the timeout
  here happens *before the handler runs*. It would not have saved a single one of the five leads.
- **Shrink `maple-core` itself** — the right long-term fix for the admin portal's latency too, but
  it's an open-ended project and this was actively dropping leads.

### Consequences
- Five codebases now. Adding one touches `firebase.json`, `function-codebases.json`, the artifact
  paths and affected-regex in `firebase-functions-merge.yml`, the build/env blocks in
  `build-check.yml` and `tools/run-integration-tests.sh`, plus the hardcoded lists in
  `validate-function-tsconfigs.sh` and `check-callable-roles.ts`. Deploys serialize per codebase,
  so this adds one more sequential unit to a full redeploy.
- **`maple-webhooks` only works while it stays small.** A function that pulls firebase-admin
  repositories, the Square SDK, or webflow-api re-inflates the bundle and reintroduces the outage
  for everything else in it. That constraint is documented at the entry point and in
  `.claude/rules/firebase-functions.md`; if a new webhook is heavier, it gets its own codebase.
- `squareWebhook` has the same 10s budget. **Correction (2026-08-07):** the first draft of this
  ADR said it was in `maple-core` — it was actually in `maple-square` (419kb), which measured
  7.5-12.0s cold. Same class of problem, different bundle; it was given its own
  `maple-square-webhook` codebase in the follow-up (see ADR-032).
- **Verified in prod 2026-08-07 after deploy: 14.4s → 3.2s cold** (0.77s warm), matching
  `maple-calendar`'s 3.2s. **Amended 2026-08-09:** both of those figures were measured soon after a
  deploy and so include a container image pull. Steady-state paired sampling puts `maple-core` at
  ~6s and `maple-webhooks` at ~2.6s (see ADR-032). The direction and the fix are unchanged — the
  magnitude was overstated, and ~6s plus two awaited beacons against a 10s ceiling is exactly the
  marginal position that failed intermittently rather than always. Confirmed as a genuine cold start by probing an idle `maple-core`
  function in the same window as a control. The codebase move deployed cleanly — firebase-tools
  relabelled the function in place, with no `functions:delete` and no gap in availability.
- The five already-failed submissions are not recovered by this change; they must be resent from
  Tally's events log after deploy. Verified 2026-08-07: all five of those leads **are** active
  subscribers in MailerLite, so no signups were lost — Tally's MailerLite integration delivers
  independently of the webhook. Only the GA4 `generate_lead` and Meta `Lead` attribution events
  were dropped.

---

## ADR-032: `squareWebhook` Gets Its Own Codebase, Separate From `maple-webhooks`

**Status:** Accepted
**Date:** 2026-08-07

### Context
ADR-031 isolated `tallyLeadWebhook` after Tally dropped five leads to 10s delivery timeouts.
`squareWebhook` runs against the same 10s ceiling (Square records `http_timeout`, shown as 504 in
the dashboard, then retries with backoff for up to 24h — the 2026-05 storm).

It was **not** in `maple-core`, as ADR-031's first draft claimed; it was in `maple-square` (419kb).
Measured cold on 2026-08-07 with invalid-signature probes:

| Function | Codebase | Bundle | Cold |
|----------|----------|--------|------|
| `squareWebhook` | `maple-square` | 419kb | 7.5s |
| `syncInventoryToSquare` | `maple-square` | 419kb | 12.0s |

Two functions, one bundle, a 4.5s spread — **cold start is a distribution, not a number**;
placement and image-cache state dominate. 7.5s of boot leaves ~2.5s for a handler whose inventory
path does a full `ProductRepository.findAll()` plus per-product writes. The 12.0s sample is over
budget before the handler starts at all.

### Decision
Give `squareWebhook` its own codebase, `maple-square-webhook` (`apps/functions-square-webhook/`),
at 141kb. Leave `processCatalogSyncRequest` and `processPosSale` in `maple-square` — they are
Firestore-triggered workers, so their cold start is not on any deadline Square is waiting on.

### Rationale
Same lever as ADR-031, and the only one that moves: bundle size is what shifts the cold-start
distribution. 419kb → 141kb buys real margin against a ceiling we do not control.

### Alternatives Considered
- **Put it in `maple-webhooks` alongside `tallyLeadWebhook`** — one fewer codebase, and the merged
  bundle (~145kb) would still be under 10s for both. Rejected: `squareWebhook` needs
  `@maple/firebase/database`, so this spends `tallyLeadWebhook`'s margin on a function that has
  Square's retries as a safety net, while Tally has none. Asymmetric risk, so keep them apart —
  exactly the rule ADR-031 wrote down.
- **Ack fast, defer everything to Firestore workers** — the pattern already used for catalog sync
  and POS sales. Still the right end state for the inline inventory/invoice/subscription paths,
  but it doesn't help the failure mode that actually bites (timeout *before the handler runs*),
  and it changes retry semantics on payment-adjacent code. Not worth bundling into this move.
- **`minInstances: 1`** — rejected for the same quota and cost reasons as ADR-031.

### Consequences
- Six codebases. The per-codebase wiring cost from ADR-031 applies again, and a full redeploy gains
  one more sequential unit.
- The webhook URL is unchanged — `FirebaseProject.functionUrl()` is
  `{base}/{functionName}`, independent of codebase — so Square's registered notification URL and
  the HMAC signature (computed over that URL) keep working. **No Square dashboard change needed.**
- `maple-square` keeps the Square SDK and the workers; only the receiver moved.
- Moving a function between codebases relabels it in place. **Confirmed on deploy 2026-08-09:**
  firebase-tools adopted `squareWebhook` under `maple-square-webhook` with no
  `firebase functions:delete` and no gap in availability (same as `tallyLeadWebhook` in legacy #758).
  The delete-and-recreate fallback was not needed and should stay a last resort — it drops
  deliveries in the gap.

### Measured outcome (2026-08-09, post-deploy)

Paired cold-start probes — all four functions hit in the same 30-minute window, three rounds, so
regional load is held roughly constant across bundles:

| Bundle | Codebase | Probe function | Cold |
|--------|----------|----------------|------|
| 90kb | `maple-webhooks` | `tallyLeadWebhook` | 2.70s / 2.49s / 2.71s |
| 141kb | `maple-square-webhook` | `squareWebhook` | 3.36s / 3.45s |
| 412kb | `maple-square` | `syncInventoryToSquare` | 5.77s / 5.73s |
| 489kb | `maple-core` | `checkAdminStatus` | 6.42s / 5.79s |

Cold start rises monotonically with bundle size, so the lever is real. The like-for-like result
for this ADR: **`squareWebhook` at ~3.4s versus ~5.7s for the bundle it left**, measured in the
same window — roughly 2.3s of extra margin under Square's 10s ceiling.

**Two measurement traps this exposed, both of which produced wrong conclusions first time:**

1. **A probe taken shortly after a deploy includes a container image pull.** The 14.4s figure in
   ADR-031 was measured minutes after a deploy and is NOT steady state; `maple-core`'s steady-state
   cold start is ~6s. The inflated number over-explained the incident — at a true 14.4s every cold
   Tally delivery would have failed, whereas only 5 of the 9 long-gap deliveries actually did.
2. **Repeated probing warms the regional image cache even though instances scale to zero.**
   `squareWebhook` measured 7.7s twice and then 3.4s twice, unchanged code. For a webhook invoked
   about once a day the 7.7s-class number is arguably the realistic first-hit cost, and the 3.4s
   figure is the optimistic one.

Practical consequence: **never conclude from a single probe.** Pair the function under test against
a control in another bundle, sample repeatedly, and treat cold start as a distribution whose tail
is what blows a delivery budget.

---

## ADR-033: One Class, One CMS Item — Layered Defence, Not a Distributed Lock

**Status:** Accepted
**Date:** 2026-09-16

### Context
`/upcoming-classes` rendered **12 cards for 8 classes**. Four pairs were the same class twice,
disagreeing about availability: the Oct 7 Stained Glass class was full while its twin advertised 8
free places.

Every duplicated pair shares one `firebase-id`, and the twins were created **35ms–974ms apart**:

| firebase-id | gap |
|---|---|
| `ixN2mcB85tO2AUckaS71` | 35 ms |
| `97bqlUCTe3LKJVhULe8F` | 126 ms |
| `xamOUcEl83EqqXqU4nzs` | 345 ms |
| `7VguAyFbWtq6BNuSQInu` | 394 ms |
| `AA65gwbCzUtPE0NbUCeC` | 663 ms |
| `O8vpohxCCKDlvkCKVVeO` | 724 ms |
| `xmXEAXlWjNVIwslA0V73` | 974 ms |

So this is a **concurrency race in the sync, not duplicate source data**. `ClassService.syncClass`
decided create-vs-update with an unguarded read-then-write (`resolveExistingItemId()` → else
`createItem()`), and **Webflow enforces no uniqueness on `firebase-id`** — there is no conditional
create, no upsert, and no idempotency key in the CMS API. Two invocations interleaving between the
read and the write both create.

The loser of the subsequent `webflowItemId` write-back is orphaned: nothing in Firestore points at
it, so no later sync updates it, and its `spots-remaining` freezes at creation time. Every stale
twin showed full capacity while its keeper tracked reality.

**What made the race routine rather than rare:** `syncClassToSquare` has `SQUARE_RELEVANT_FIELDS`
and skips writes that change nothing material; `syncClassToWebflow` had no equivalent, so
`syncClassToSquare`'s own `updateSquareSyncIds` write-back re-fired it while the first invocation
was still in flight and had not yet stored `webflowItemId`. One admin save, two concurrent syncs,
both seeing `undefined`.

### Decision
Four layers, in order of how much of the problem each removes:

1. **`WEBFLOW_RELEVANT_FIELDS` guard on `syncClassToWebflow`**, mirroring the Square sibling. This
   removes the dominant *source* of concurrency rather than coping with it.
2. **Only a confirmed 404 may route to `createItem`.** `getItemById` re-throws anything that is not
   a 404, and `findAllByFirebaseId` no longer swallows scan failures. "I could not tell" is not
   "it does not exist".
3. **An in-process mutex** (`ClassService.inFlight`, keyed by class id) serialising concurrent
   syncs for the same class within one container — the common case, since `syncClassToWebflow` and
   `syncRegistrationCount` share a module instance.
4. **Reconciliation on resolve.** `findAllByFirebaseId` returns *every* match; more than one means a
   create raced, so keep the oldest (deterministic, so racing instances agree) and delete the rest.

**The cross-instance race is deliberately left open.** Two Cloud Run instances still share no lock.
Layer 3 does not help them; layer 4 cannot *prevent* the second create, only converge afterwards.

### Rationale
Closing the cross-instance race properly needs a distributed lease, and the only lock available is
Firestore — which `ClassService` has no access to by design. It is a Webflow client; giving it a
Firestore dependency to serialise itself inverts the layering and drags `firebase-admin` into a
library whose whole job is the CMS API.

The measured cost of leaving it open is low. With layer 1 in place, a class write no longer fans out
into concurrent syncs at all, which is what actually produced all seven observed duplicates. Layers
2–4 cover the residue: a transient failure can no longer manufacture a create, and any duplicate
that does appear is reconciled by the next sync instead of persisting indefinitely.

### Alternatives Considered
- **A Firestore lease/transaction around the sync.** The only true fix for the cross-instance case.
  Rejected for now: it inverts the layering (above), and it adds a failure mode of its own — a lease
  held by a crashed instance blocks syncs until it expires. Revisit if duplicates recur *after*
  layer 1 ships, which would be evidence the cross-instance path is real in practice rather than
  theoretical.
- **Post-create dedupe only** (create freely, clean up after). Simpler, but it means every race
  briefly publishes a wrong card to the live site, and the cleanup itself races.
- **A uniqueness constraint on `firebase-id`.** Not available — Webflow's CMS API has no unique
  fields, no conditional create and no idempotency key. This is the root reason the invariant has to
  be upheld in our code.
- **Deterministic slugs as a de facto key.** Rejected: Webflow auto-suffixes slug collisions on
  create (`name-94fde`) and 400s on update, which is what legacy #395 already worked around — the slug
  cannot carry identity.

### Consequences
- `libs/firebase/webflow/src/lib/class-identity-contract.integration.spec.ts` states the invariant
  as a named contract and exercises it against the real SDK, because it is stateful and cross-call —
  a mocked client or a mapper test cannot observe it.
- **Do not remove the mutex on the grounds that reconciliation covers it.** They cover different
  cases: the mutex prevents the duplicate, reconciliation only cleans one up after it has been live.
- **The Webflow SDK retries 5xx internally**, so a single transient failure never reaches our code.
  Layer 2 therefore matters for *sustained* failures and 429s, not one-off blips — and any test
  injecting a failure must arm several to outlast the retries, then disarm before verifying.
- The Webflow mock gained `failNextWebflowLookups` / `clearWebflowLookupFailures`
  (mirroring `declineNextPayment` in the Square mock). Without failure injection the mock could only
  succeed or 404, which is precisely why layer 2's bug was invisible: the existing spec rejected
  `getItem` with a bare `Error` and asserted a create, passing identically for a 500.

---

## ADR-034: Lessons Are Booked and Paid a Few at a Time, Not Generated and Marked

**Status:** Accepted
**Date:** 2026-10-05
**Epic:** #156 (slices #157–#162)

### Context
Music lessons were built around two automations:
- **Generated lessons.** A standing weekly arrangement materialised concrete lessons ahead of time:
  12 weeks at first, then a daily top-up to 4 (#148).
- **Marking.** A lesson counted for billing, the Hope queue, teacher payouts and needs-attention only
  once someone marked it **taught** (or **no-show**).

Behind both sat automatic charging: billing rules and a daily `runLessonBilling` job.

That is not how the studio runs. Katie has about five minutes at the end of a lesson, roughly one
lesson in four, to book the student's next four lessons and take payment. Nobody marks lessons taught.
The result:
- Every rule keyed on `rendered` saw nothing until someone did.
- The calendar and the Spruce Room filled with unpaid lessons for students who hadn't committed to them.
- The student page, built for auditing, buried the one thing she needed among tools she never used.

### Decision
1. **The weekly time is a planning note.**
   - It records a student's usual slot, for the Students list (grouped by day) and the Typical week.
   - **It books nothing.** Saving one creates no lessons. The materialiser's schedule is a logged
     no-op, kept deployed because CI never prunes a function and deleting it would leave the old
     revision running.
2. **Lessons are booked on demand, a few at a time, with payment in the same action.**
   - The student page opens on **Next lessons**: the upcoming lessons already booked and unpaid,
     topped up from the weekly time (`planNextLessons`, `buildNextLessons`).
   - One button books the missing dates, then charges the card. With no card, it sends one invoice.
   - If payment fails, the lessons stay booked, and the message says so.
3. **A past lesson that was not deleted happened** (`lessonHappened`).
   - Past-lesson charging, the Hope queue, Hope submissions and teacher payouts use this rule.
   - Hope still never takes a no-show.
   - A lesson that didn't happen is **deleted**. There is no marking, and no cancel or no-show in the UI.
4. **Unpaid past lessons are not problems to chase.**
   - Past payments were settled outside the portal.
   - Needs-attention keeps flagging only lessons someone explicitly marked, which no longer happens.
   - The Activity tab labels paid lessons and leaves unpaid ones unlabelled. It can still charge or
     invoice one from a row menu.
5. **Automatic charging is paused.**
   - `runLessonBilling` is a logged no-op (`LESSON_AUTOPAY_PAUSED`). `triggerLessonBilling` still runs
     it by hand.
   - **Lesson Billing** (`/lesson-billing`) is removed from the nav (#162). The route and its code
     stay, admin-only by URL.

### Rationale
- It matches the real workflow: the end of a lesson is when the family commits and pays. Booking and
  payment belong in one action at that moment, not in a job running at 9 AM.
- Generated lessons claimed the Spruce Room for students who hadn't committed. Booked lessons claim
  only what was paid for, or what was deliberately booked.
- "Past and not deleted means it happened" removes a chore nobody did. The old rule made money and
  Hope claims invisible until someone remembered to mark.

### Alternatives Considered
- **Keep the 4-ahead top-up and charge for the next 4 unpaid.** Rejected by the studio. The calendar
  would show lessons nobody had committed to, and a forgotten student kept holding the room.
- **Keep marking, but make it easier.** Rejected: no ritual is cheaper than none. Deletion already
  covers the rare lesson that didn't happen.
- **A cutover date** ("past means happened" only from merge on). Rejected: it hides real history and
  leaves a permanent special case. The prod check found 25 private-pay and 2 Hope unmarked past
  lessons, handled by not calling them out (decision 4).
- **Delete the paused functions.** Rejected for now: CI doesn't prune, so deleting the code would
  leave the old revisions live and running. They are no-ops first; retiring them is a hand-run
  `firebase functions:delete` plus a cleanup PR.

### Consequences
- **One-time cleanup.** `tools/remove-unbooked-generated-lessons.ts` deleted 39 unpaid generated
  lessons 4 or more weeks out in prod, and their room events.
- **The Typical week reads lesson slots from weekly times,** not inferred recurrence, because a student
  between bookings has no history (#160).
- **Dead code was removed:** `CommitLessonsCard`, `LessonList`, the student-row launchers and the old
  table.
- **To bring automatic charging back:**
  - set `LESSON_AUTOPAY_PAUSED` to false;
  - restore the `Lesson Billing` nav entry (see the comment in `nav-groups.tsx`);
  - change the paused-charging wording on `/lesson-billing` and in `RunBillingCard`, which say the morning job takes nothing;
  - assign billing rules to students;
  - check that rules and the one-button flow agree on what "the next lessons" are. Both use
    `coveredLessonIds`, so a lesson can't be charged twice.
- **Generated lessons are retired (2026-10-09).** The studio confirmed it won't want them back, so
  `materializeLessonSchedules` and its admin twin `triggerMaterializeLessonSchedules` were removed from
  the code and deleted from both projects. The twin was also a hazard while it existed: it called the
  materialiser directly, past `AUTO_BOOKING_PAUSED`, so any admin request could still generate lessons.
  Bringing generation back now means restoring those two libraries from git history. Booked lessons
  would then mix with generated ones; the planner already counts any upcoming unpaid lesson toward the
  four, whoever created it.
- **`triggerLessonBilling` deliberately ignores `LESSON_AUTOPAY_PAUSED`.** It is the manual "run
  billing" button on `/lesson-billing` (off the nav, admin-only), and the studio wants it to stay a
  manual override that charges when pressed. Only the daily `runLessonBilling` schedule is paused.

---

## ADR-035: Payouts Are Claimed Through a Ledger of Deterministic IDs, in One Transaction

**Status:** Accepted
**Date:** 2026-09-29

### Context
Contract instructors are paid a monthly statement for the class sessions they taught (80% of
what the student paid, after discount and before tax, split evenly across sessions). David pays
them outside the app and records the payment. The one thing the software must get right is that
**nothing is ever paid twice**: not by generating a statement twice, not by two admins pressing
Generate together, and not by voiding a statement and regenerating it.

The existing artist-payout path does not guarantee this. `generatePayout` creates the payout and
then stamps each sale with `payoutId` in parallel, outside any transaction. Two concurrent
generates can each read the same unstamped sales. A crash between the two steps leaves a payout
whose sales were never stamped.

### Decision
A `payoutLedgerEntries` collection holds one document per payable unit, at an id derived from
what it pays for:

- `class-session_{registrationId}_{sessionIndex}`: one registration's share of one session
- `class-refund_{registrationId}`: the clawback when a paid-out registration is later refunded

Generating a statement is one Firestore transaction. It reads every proposed entry id and refuses
if any entry already exists (until #344 it also refused a second live statement for the month; see
Consequences). Otherwise it writes the statement and all of its entries. Voiding a pending statement
deletes its entries in the same kind of transaction, which releases them to be claimed again.
Statements carry snapshots of their lines, so they read the same forever.

The pure draft builder (`buildClassInstructorStatementDraft`) decides which ids a statement
would claim. The transaction decides whether it may.

### Rationale
- A deterministic id makes "already paid?" a point read instead of a query, and it is a
  question Firestore's transaction contention can answer: the loser of a race sees the winner's
  entries and gets "refresh and try again".
- A separate ledger, rather than a `payoutId` stamped on each registration, keeps registrations
  moving toward immutability (#82). It also gives the lesson-teacher payout-owed ledger (#58) a
  home, as another `kind`.

### Alternatives Considered
- **Stamp `payoutStatementId` on registrations (the artist model).** One registration spans
  several sessions and months, so a single stamp can't say which sessions were paid. It would also
  mutate a record we want append-only.
- **One statement per (instructor, month) at a deterministic id.** That prevents duplicate
  statements, but not a session being claimed by two different months' statements (stragglers
  make that possible), and a voided statement couldn't be regenerated at the same id.

### Consequences
- Void is the only path that deletes ledger entries, and only for a pending statement. Paid
  statements are final; a later refund is a negative `class-refund_` entry on the next one.
- A statement's writes are bounded by Firestore's 10 MiB transaction size, not a document count.
  A month is tens to low hundreds of entries.
- Session keys are indexes into the class's sorted sessions. If sessions are edited after some
  were paid, the keys can shift. A pending statement reports `sessions-changed` as stale; a paid
  one is not reconciled.
- Refunds made directly in the Square dashboard are invisible: only `cancelRegistration` records
  `refundedAt`.
- **Amended 2026-11-21 (#344): statements are on demand.** David pays some instructors after
  each class, so a statement is no longer one per instructor per month and no longer waits for
  the month to end. Generate claims every finished session no statement holds (optionally only
  up to a `throughDate`), and `month` became a label: the month of the latest session covered.
  The transaction dropped its "a live statement exists for this month" refusal; the ledger ids
  were always the real guard and still are. Two statements racing for the same sessions read the
  same entry ids, and only one can create them.
- The artist-payout path was brought up to the same guarantee when it moved onto the `payouts`
  router (#145), without a ledger: a sale is already one payable unit, so its `payoutId` stamp is
  the claim. `PayoutRepository.generate` reads every sale, refuses if any is stamped, and writes
  the payout and all the stamps in one transaction.

---

## ADR-XXX: [Title]

**Status:** Proposed | Accepted | Deprecated | Superseded
**Date:** YYYY-MM-DD

### Context
What is the issue that we're seeing that is motivating this decision?

### Decision
What is the change that we're proposing/doing?

### Rationale
Why is this the best choice?

### Alternatives Considered
What other options were evaluated?

### Consequences
What becomes easier or harder as a result?
```

---

*Last updated: 2026-10-09 (ADR-037 added for App Check and request throttling on public callables)*

---

## ADR-036: Unit Tests Run Per Nx Project, Merged by a Root `test.projects` Glob

**Status:** Accepted
**Date:** 2026-10-08

### Context
`pnpm test` ran `nx run-many -t test` and failed on main for ~30 projects. Those targets used the
deprecated `@nx/vitest:test` executor, which could not load several hand-written lib configs, and
they covered only 161 of the 328 unit specs. CI never used them: it ran one root `vitest run`
over a flat glob, so the per-project targets were dead weight that drifted.

### Decision
Use the conventional Nx + Vitest layout:

- Every project with unit specs owns a `vitest.config.mts`, written by
  `nx g @nx/vitest:configuration`. The `@nx/vitest` plugin infers its `test` target, so
  `nx test <project>`, `nx affected -t test` and `pnpm test` (`nx run-many -t test`) are cached
  per project. Workspace tool specs are the `tools` project.
- The root `vitest.config.mts` lists those configs in `test.projects` **by glob**, and holds the
  root-only coverage options. CI runs it (`vitest run --coverage`) for the merged coverage gate.
- Emulator-backed integration suites and `pos-sandbox-e2e` get an inferred `e2e` target from a
  second plugin instance, so `nx run-many -t test` never needs emulators.
- Configs use Vite's native `resolve.tsconfigPaths`, not the Nx 23-deprecated `nxViteTsPaths()`.
  The default environment is `node`; a spec that needs a DOM says so in a
  `// @vitest-environment jsdom` docblock, as before.
- `tools/check-vitest-projects.ts` (CI) fails when a tracked spec belongs to no project.

### Consequences
- A new library with specs needs a config. The CI guard says so and prints the generator command.
- About 140 small config files. They are generated, and each one is the project's own definition
  of how its tests run, which is what makes per-project caching and `affected` possible.
- An explicit `test.projects` list is how the Nx 23 migration once dropped ~90 specs from CI.
  The glob and the guard together close that gap.

---

## ADR-037: App Check and Request Throttling on Public Callables

**Status:** Accepted (enforce phase)
**Date:** 2026-09-29

### Context
The Webflow widgets call about a dozen callables that take no sign-in: registration and
checkout, Craft Club and Music Together payment-method updates, discount lookups, and the
manage-link emails. We want these endpoints to verify that calls come from our widgets, and to
serve them at the volume a family actually generates.

Our functions are gen-2 `onRequest` built by `Functions.endpoint`, not `onCall`, so Firebase's
built-in `enforceAppCheck` option does not apply.

### Decision
Two opt-in steps in `runRequestPipeline`, declared per endpoint on the builder chain:

1. **`.withAppCheck(mode)`** verifies the `X-Firebase-AppCheck` header (which `httpsCallable`
   attaches once the widget has initialized App Check with reCAPTCHA Enterprise) through
   `firebase-admin/app-check`. Modes:

   | mode | behaviour |
   |---|---|
   | `off` | not checked |
   | `monitor` | verified and logged (`{"event":"app_check",…}`), never rejected |
   | `enforce` | a missing or invalid token gets 401 `UNAUTHENTICATED` |

   The effective mode is the lower of the endpoint's mode and the `APP_CHECK_MODE` value in
   `.env.dev` / `.env.prod`. An unset value means `off`.

2. **`.throttling(scope, rules)`** counts each request against fixed-window rules keyed on the
   client IP and on an account field (email or session token). A request over a limit gets 429
   `RESOURCE_EXHAUSTED` before validation or the handler run. Counters live in
   `requestThrottles/{scope}:{rule}:{sha256(key)}:{windowStart}`, written in a transaction, with an
   `expiresAt` for a TTL policy. Presets and limits are in `throttle.utility.ts`
   (`paymentThrottles`, `emailLinkThrottles`, `codeLookupThrottles`).

Rollout is two PRs: **monitor** first (all ten endpoints, `APP_CHECK_MODE=monitor`), then
**enforce** once the logs show real widget traffic arriving with valid tokens across browsers,
Safari included.

### Rationale
- **Opt-in per endpoint.** Admin callables already require a signed-in role, and the admin app's
  public signing page is not a widget. Only endpoints that ask for it pay the verification call.
- **Env ceiling.** Turning enforcement down is a one-line `.env.prod` change, not an edit to ten
  libraries.
- **Warmup runs first.** Warmup pings are answered before App Check and throttling, so they keep
  booting instances and are never counted.
- **Right-most `x-forwarded-for`.** Google's front end appends the address it saw, so the
  right-most entry is the one it vouches for. `context.ip` keeps the left-most entry for ad
  attribution; throttling uses `extractTrustedClientIp`.
- **Firestore over memory.** `maxInstances` is 1 today, but an in-memory counter resets on every
  cold start and deploy, and would silently split if an endpoint were ever given more instances.
  Every access is a document-id read, so no composite index is needed.
- **Fails open.** If the counter store errors, the request runs and the error is logged. A
  Firestore problem must not turn into families being unable to register.
- **Hashed keys.** Counter ids hold a truncated SHA-256 of the email, token or IP, never the raw
  value.
- **Generous limits.** Payment: 20 per IP and 12 per account per hour (raised from 8 after the first week
  of real checkouts showed a family needing seven attempts). Email links: 10 per IP and
  3 per address per hour. Code lookups: 30 per IP per 10 minutes. A family retrying a declined
  card should never reach them.

### Alternatives Considered
- **Converting to `onCall` for `enforceAppCheck`.** This changes the wire format for every
  widget and the router, for a check that is a dozen lines in the pipeline.
- **In-memory token bucket.** Rejected for the reasons above.
- **reCAPTCHA checkbox challenge.** This adds friction to every checkout. Score-based reCAPTCHA
  Enterprise behind App Check is invisible.

### Enforce phase
`.env.prod` sets `APP_CHECK_MODE=enforce`, and nine of the ten endpoints declare `enforce`.
`createRegistrationCheckoutLink` stays `monitor`: it is the hosted-checkout fallback for a
browser whose in-page card form cannot start, takes no card, and must keep working if that
browser also cannot obtain a token. `.env.dev` stays `monitor` so the post-merge E2E against dev
keeps working without reCAPTCHA. `app-check-config.spec.ts` fails CI if an env file enforces
while its project's widget site key is empty. To roll back, set `.env.prod` back to `monitor`.

### Refused families (2026-12)
On 2026-12-04 a family in Facebook's built-in browser on an iPad was refused twice on
`createRegistration`: the App Check exchange failed in that browser, so the SDK sent no token
(`result: "missing"`). Nothing was charged, but the page said to refresh, and they left. In the
month before, 53 real registration calls passed and only this one family was refused; every other
refusal was the `run.app` crawler.

Two changes followed, keeping `enforce`:
- The checkout form treats `functions/unauthenticated` from a payment as "refused by App Check":
  it says nothing was charged and offers the hosted checkout (`createRegistrationCheckoutLink`,
  still `monitor`) on the first refusal. With a gift card applied, which the hosted page cannot
  take, it suggests opening the page in Safari or Chrome.
- Prod alert policy **"Real customer refused by App Check (ADR-037)"**: a log match on a 401 to
  a `POST` whose referer is the public site, which the crawler (GET, no referer) never produces.
  It emails the same channel as the throttle alert, at most hourly. Definition:
  `tools/monitoring/app-check-refused-alert.json`; recreate it with
  `curl -X POST …/v3/projects/maple-and-spruce/alertPolicies -d @<file>`.

Then the class widget stopped waiting for pay to find out:
- **Checked on open.** `checkWidgetVerification()` (`firebase-init.ts`) asks for a token when the
  widget mounts. If none comes, the form leads with the hosted checkout ("Continue to secure
  checkout") as the normal way to pay: no card box, no Apple/Google Pay, no error. Until the check
  answers, the card form shows as usual. GA counts it as `hosted_checkout_offered`
  (`reason: browser_unverified`). Only where the project enforces App Check (`APP_CHECK_ENFORCED`, kept equal to
  `APP_CHECK_MODE` by `app-check-config.spec.ts`): in dev, headless E2E browsers never get a token
  and must still pay by card.
- **A blocked reCAPTCHA cannot hang the widget.** When reCAPTCHA's script never loads, the App
  Check SDK waits for its onload forever, and Firebase's callable client awaits the token *before*
  its own 70s timeout starts, so every call (the class itself, the hosted link) would hang.
  `boundedRecaptchaProvider` fails the token request after `RECAPTCHA_WAIT_MS` (5s), and at once
  after that until the script appears; the call goes out without a token.
- **Proven end to end.** `apps/registration-e2e/src/app-check-blocked.spec.ts` runs the real widget
  with real reCAPTCHA App Check (`?appCheck=recaptcha` on the harness), blocks reCAPTCHA at the
  network, and checks the class loads, the hosted checkout is offered, and it reaches a Square
  sandbox link. `enforce` itself still has no emulator, so the server side is unit-tested only.

If that alert fires often, drop the affected endpoint to `monitor` rather than lose families.

### Counting visitors (2026-12)
- **An IPv6 visitor is a /64.** A connection gets a whole /64, so `extractTrustedClientIp` shortens an
  IPv6 address to its network (`visitorAddress`). Everything that counts per visitor uses it.
- **Pricing with a code counts like a code lookup.** `publicSite/calculateRegistrationCost` is counted
  only when the request carries a `discountCode`; plain price changes are never counted.
- **Open hosted checkouts.** A visitor can start 3 in 15 minutes, the life of a seat hold. A start that
  fails is not counted. It fails open (`open-checkout-limit.ts`).
- Prod alert **"PIN or gift card lockout (ADR-037)"** (`tools/monitoring/lockout-alert.json`) emails the
  same channel as the others.

### Consequences
- Adding `.withAppCheck()` / `.throttling()` to an endpoint breaks its spec's hand-rolled builder
  mock until those two methods are added to it.
- The Admin App Check API is called once per protected request, adding a network hop.
- A Firestore TTL policy on `requestThrottles.expiresAt` has to be enabled per project (manual,
  `gcloud firestore fields ttls update`); without it, spent windows accumulate but are harmless.
- The enforce PR must keep `.env.dev` at `monitor` (or supply a debug token), because the
  post-merge E2E against dev runs the widgets without reCAPTCHA.

---

## ADR-038: Private Group Hours Are a Class Format, With Each Hour a Session

**Status:** Accepted
**Date:** 2026-10-25

### Context
Holiday ornament parties sell a private hour in the Spruce Room to one group, for a flat fee per
group, on one to three dates. Staff ring up whatever the group makes at the register afterwards.
This is not a seat sale: the host picks the hour, the whole room is theirs, and the group size
only bounds the booking.

Katie should set these up and manage them on the same class pages she already uses (#272).

### Decision
`Class.format` is `'seats'` (the default, and what a missing field means) or `'privateHours'`. For
private hours:

- **Every session is one bookable hour.** The form builds sessions as dates × start times
  (`buildPrivateHourSessions`). Validation refuses hours that overlap (`sessionsOverlap`).
- `capacity` is the largest group and `priceCents` is the price per group.
- There is no minimum enrollment and no class-wide registration cutoff. Each hour closes when it
  starts.
- Ornaments are a plain Square POS item and are never tied to the booking.

### Why sessions, not a new slot list
Sessions already drive the room calendar (so each hour blocks the Spruce Room on its own), the
room conflict check in the form, the calendar feeds and the Webflow date fields. A separate
`slots[]` would have to be threaded through all of them.

### Why a format, not a new entity
A separate booking type would be cleaner internally, but it would copy the whole class pipeline:
Webflow sync, the registration widget, Square checkout with tax, confirmation and reminder emails,
refunds, the roster and attribution. It would also give Katie a second place to look.

### Booking an hour
A registration for a private-hours class carries `slotStart` (one of the sessions) and `groupSize`,
with `quantity` 1. The reservation transaction refuses an hour any active registration already
holds, using the same class query as seats, so no new index is needed. `getBookableCapacity` is the
number of hours, so "spots remaining" means open hours everywhere that compares against it. Each
hour closes when it starts. Receipts, the confirmation email, the widget confirmation and the
reminder all name the booked hour, and an edit that removes a booked hour is refused.

### Consequences
- Anything that counts seats has to learn the hour rule. The admin does: the roster lists hours by
  day with the group holding each, the class table and dashboard count booked hours against the
  number of hours, and the Today card shows a private hour only once it is booked.
- A waitlist entry can name the hour it waits for (no hour = any hour). When a booking frees an
  hour that hasn't started, everyone waiting on it or on any hour is emailed once, and only those
  entries are removed. The first to book gets it, as with the class waitlist.
- An instructor's share of a private hour is the whole group price, paid once that hour ends. Its
  ledger entry id doesn't use the session index, so adding hours later can't make a paid booking
  read as unpaid.
- `syncClassToSquare` gives a private-hours class no POS item, so the register can't book an hour.
  Hours are booked online through the class page.

---

## ADR-039: Security Fixes Merge and Deploy Themselves When the Change Is Mechanical

**Status:** Accepted
**Date:** 2026-11-07

### Context
The Dependabot-alert-to-`@claude`-issue loop had been dead since the repo moved to the org: its
PAT and Claude token secrets were never recreated, and Dependabot reports zero alerts here anyway
because it cannot read the pnpm 11+ lockfile. Meanwhile the PR `Security Audit` job failed any
PR whenever a new advisory was published against something already on `main`.

### Decision
- `pnpm audit` is the source of truth, not Dependabot.
- The PR job fails only on advisories the PR adds (`tools/security-autofix.ts pr-check`).
- A daily workflow (`security-autofix.yml`) fixes high/critical advisories: a targeted
  `pnpm update <pkg> -r`; then Claude, following `docs/guides/dependency-overrides.md`, for
  anything a parent pins; then `pnpm audit --fix override` if no Claude token is configured.
- It merges its own PR, and dispatches the deploy, only when CI is green and the change is
  mechanical: dependency manifests only, fixes at least one advisory, adds none, and no package
  crosses a major version (direct or transitive). Everything else waits for a human.

### Consequences
- Merging to `main` deploys to prod, so an eligible fix reaches prod with no person in the loop.
  The gate plus the full PR suite (unit, integration, four E2E suites) is the safety.
- The workflow acts as GITHUB_TOKEN. GitHub holds `pull_request` runs on its PRs for approval
  and starts no `push` workflow for its merges. It approves the held `build-check.yml` run
  (falling back to dispatching it on the branch, with a commit status so the result shows on
  the PR) and dispatches `firebase-functions-merge.yml` after merging.
  That needs "Allow GitHub Actions to create and approve pull requests" on, at org and repo level.
- `pnpm audit --fix update` was rejected as the first tier: it re-resolves the whole lockfile and
  bumped ~20 direct dependencies to fix one transitive advisory.


## ADR-040: Oxlint Replaces ESLint

**Status:** Accepted
**Date:** 2026-12-22

### Context
`typescript-eslint` was one of the things keeping the repo off TypeScript 7, and linting took about
20 seconds. The move also turned up that `@nx/enforce-module-boundaries` had never run in CI: with
no cached project graph it skips every file and passes.

### Decision
- `pnpm lint` runs Oxlint (`oxlint.config.mts`). ESLint is not run anywhere.
- JavaScript, TypeScript and React rules are Oxlint's own. SonarJS, the Nx import rule and our two
  rules (`tools/oxlint-maple-plugin.mjs`) run through its JavaScript plugin support.
- Rules are listed one by one, so an Oxlint upgrade does not switch on new ones.
- `tools/lint.sh` builds the project graph first and fails if it cannot.

### Consequences
- Oxlint's JavaScript plugin support is labelled alpha. Before the switch, both linters ran on
  deliberate violations and on the whole repo; results matched apart from the points below. After
  an Oxlint or SonarJS upgrade, compare warning counts, not only pass or fail.
- `sonarjs/no-commented-code` (a warning) finds nothing under Oxlint, so it is off.
- Unused variables starting with `_` are no longer reported.
- `eslint` stays installed because the SonarJS and Nx plugins load it.
- TypeScript 7 still waits on Nx, whose packages accept only TypeScript 5 and 6.


## ADR-041: A Typed API Contract of Our Own, Not oRPC

**Status:** Accepted for the whole admin app, after a trial on `discounts` (#414). Rollout: epic #415, phase 7.
**Date:** 2026-12-22, accepted 2026-12-23

### Context
The browser names a function by a string and states its types by hand:
`callRoute<GetDiscountsRequest, GetDiscountsResponse>('discounts', 'getDiscounts', …)`. Nothing
checks that the name exists or that the types belong to it. The types also say `Date` where text
arrives. About 25 hooks convert it back by hand, and about 15 more return types with dates in them
and convert nothing. Not every one of those is a bug, but one was: Sync Conflicts showed a dash for every
detected time (#441).

#414 proposed oRPC. Three designs were tried in a throwaway project against oRPC 1.17.4 and Vest 6.3.5:

- **A. oRPC throughout:** its contract, client and server handler.
- **B. oRPC's contract and client** over our own request pipeline and message format.
- **C. A contract of our own** over the same pipeline. About 50 lines, no dependency.

| | A | B | C |
|---|---|---|---|
| Wrong route, request or answer is a compile error | Yes | Yes | Yes, all five planted mistakes caught |
| Dates arrive as dates | Yes | Yes | Yes |
| Our errors reach the person | **No.** A plain `Error` becomes "Internal server error" | Yes | Yes |
| A page loaded before a deploy keeps working | **No.** Its message format is different | Yes | Yes |
| Sign-in, roles, App Check, throttles, CORS, warmup | Rebuilt as oRPC middleware | Unchanged | Unchanged |
| `check-callable-roles.ts` | Rewritten | Unchanged | Unchanged |
| Added to a page, gzipped | 8.1 KB | 3.2 KB | 0.4 KB |
| Added to a function | 37 KB, loads in 2.7 ms | 23 KB, 2.0 ms | 0.5 KB, 0.3 ms |

Size does not decide this. Two things do:

- **oRPC is between major versions.** v2 is in beta, and its migration guide says a v1 RPC client and
  a v2 server cannot talk to each other, so both sides must deploy together. Ours never do: the
  site and the functions deploy separately, sometimes hours apart, and a tab can stay open for days.
- **The pipeline is what we would have to replace, and it is the part that works.** What we lack is
  the contract.

### Decision
Take the idea, not the library: **design C**, tried on `discounts`.

```ts
// @maple/ts/firebase/api-contract — shared. No React, no Firebase.
export const discountsApi = defineApi('discounts', {
  getDiscounts: route<GetDiscountsRequest, GetDiscountsResponse>(),
  deleteDiscount: route<DeleteDiscountRequest, DeleteDiscountResponse>(),
});

// Server. A missing route, or a handler with the wrong answer, does not compile.
export const discounts = Functions.router(discountsApi, {
  getDiscounts: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(async (data, context) => { … }),
  …
});

// Browser.
const { discounts } = await api(discountsApi).getDiscounts({ status });
```

How each existing part carries over:

| Part | In the trial |
|---|---|
| Sign-in, `requiringRole`, App Check, throttling, CORS, warmup, secrets | Same code, same order. The contract only adds types |
| Role check tool | Still reads the gate written on each route. A test must prove it fails on an ungated route written the new way |
| `{ data }` envelope and the Firebase client | Unchanged, so the emulator, tokens and old tabs all keep working |
| Dates | Sent as the same text as now, with a `__meta` list of where they are, beside the data, written and read by `superjson`. An old client ignores the list. Text that only looks like a date is left alone |
| Errors | Unchanged messages and statuses |
| Input checks | **The existing Vest suites, called in the handler as now** |
| TanStack Query | Unchanged. The client returns plain promises, so an Angular app can use it too |

**Why Vest stays, for both repos.** The same suites check the forms and the server, and partial
updates need the stored record, which only the handler has. Vest can be passed to oRPC as a schema
and did not leak errors between the calls tried, but it hands back what it was given: an unknown
field and a text date both came through unchanged. So neither the contract nor Vest drops fields
that should not be there, and `createDiscount` stores whatever it is sent. That is true today and
is a separate decision, about using Valibot (1.1 KB) at the door for routes the public can call.

### The trial
1. **Server first.** The contract library, and `Functions.router` accepting a contract. Existing
   routers keep working as they are. `discounts` moves to it and starts sending `__meta`.
2. **Then the browser, only once step 1 is live in production.** A new page must never meet an old
   server: the old one would store the `__meta` list on the discount. `useDiscounts` uses the typed
   client and its hand-written types go.
3. **Then this record** becomes Accepted, Adjusted or Rejected, with what was learned.

It is a success if:
- the integration and role tests for discounts pass without being changed;
- an ungated route still fails the build;
- a wrong route name or field is a compile error in both places;
- a discount's dates are dates in the browser with no conversion code;
- the hook and router are shorter than they were; and
- nothing gets noticeably slower. Measured before and after: `maple-core` build time, bundle size and
  load time, type-check time, and the discounts page's JavaScript.

The goal of #415 is to modernize and streamline while keeping build and run time fast. If the code is
not simpler, or something is slower, this does not go past discounts.

### What the trial showed
| | Before | After |
|---|---|---|
| `maple-core` build | 4.8 s | 4.6 s |
| `maple-core` bundle | 855,863 bytes | 857,231 bytes |
| `maple-core` load | 473 ms | 451 ms |
| Type check | 2.6 s | 2.8 s |
| `/discounts` JavaScript, gzipped | 375 KB | 380 KB |

- The timing differences are noise. The 5 KB is `superjson`. Every admin page pays it once, because the
  pages share the data library, and it does not grow as more domains move.
- The existing discount and role tests passed unchanged. An ungated route still fails the build, and
  nine planted type mistakes did not compile.
- The hook is about 20 lines shorter and no page code converts a discount's dates.
- **One pull request per change is enough.** The trial shipped the server and the page separately.
  Production deploys functions before the admin app, and leaves the app alone if they fail, so a
  router and its hooks can move together. A rollback still goes page first.

**Scope:** routes the admin app calls. The Webflow widgets keep calling as they do now. They ship on
their own schedule and the public waits for them to load, so the extra size needs its own case.

### tRPC, the established choice
tRPC 11.37 has had a stable major version since March 2025 and about twice oRPC's downloads. It was
tried two ways.

- **Throughout:** dates and our error messages arrive intact, but the pipeline is rebuilt as its
  middleware and old pages need the old functions kept alongside.
- **Behind a thin adapter** (17 lines) over a stand-in for our pipeline: this works. Dates, errors,
  the role gate and an old page's request were all right, so rebuilding the pipeline is avoidable.

The adapter was turned down because it passes over tRPC's own request handling and permissions,
leaves us with custom code to keep working through its upgrades, defines each route twice, and takes
the browser's types from server code. It adds 8.6 KB to the browser, against about 5.5 KB for our
contract with `superjson`. It stays open to us: the request format is the same, so tRPC could be put
on top later.

One caution from the tests, true of every option here: a route with no run-time input check accepts
a request in the wrong format and runs with no input. Types do not refuse anything.

### When to look at a library again
If any of these is true: other developers join who would know tRPC already, someone outside our two repos needs the API, we want a
published OpenAPI description, or we need streaming. A contract makes that later move easier.

### Consequences
- About 50 lines to own, nearly all types. `superjson` does the part with real logic, the dates.
- The types are a promise the compiler checks, not a check at run time. That is what we have now.
- **Mountain SOL** can copy the contract file: it uses the same envelope, and nothing in it needs
  React. Its server needs the same small change to its router.
- Epic #415 phase 7 converts the other domains, combining functions (#61) in the same pass.

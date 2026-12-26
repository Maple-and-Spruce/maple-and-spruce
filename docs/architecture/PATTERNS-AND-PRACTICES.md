# Maple & Spruce - Patterns and Practices Guide

> Patterns inspired by [Mountain Sol's platform](https://github.com/MountainSOLSchool/platform), adapted for Next.js/React with Firebase

**See also**: [SOL-PATTERNS-REFERENCE.md](./SOL-PATTERNS-REFERENCE.md) for detailed source code references.

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Folder Structure](#folder-structure)
3. [State Management Patterns](#state-management-patterns)
4. [Data Access Patterns](#data-access-patterns)
5. [API & Backend Patterns](#api--backend-patterns)
6. [Firebase Cloud Functions](#firebase-cloud-functions)
7. [Payment Processing](#payment-processing)
8. [Authentication & Authorization](#authentication--authorization)
9. [UI Component Patterns](#ui-component-patterns)
10. [Validation Patterns](#validation-patterns)
11. [Error Handling](#error-handling)
12. [Dates and Clock Changes](#dates-and-clock-changes)
13. [Testing Strategy](#testing-strategy)
14. [Third-Party Services](#third-party-services)
15. [Dependencies](#dependencies)

---

## Architecture Overview

### Core Principles

1. **Monorepo with Nx** - Single repository, multiple apps, shared packages
2. **Type Safety First** - Strict TypeScript everywhere
3. **Repository Pattern** - Abstract database from business logic
4. **Server-First** - Business logic lives on the server (API routes/Cloud Functions)
5. **Explicit State** - No implicit loading states; use discriminated unions

### Tech Stack

| Layer | Technology | Purpose |
|-------|------------|---------|
| Frontend | Next.js 15 + React 19 | Web application |
| UI Components | MUI (Material UI) | Component library |
| Design System | Google Material Design | Design language |
| State | React hooks + Context | Local/global state |
| Database | Firebase Firestore | Primary data store |
| Auth | Firebase Authentication | User management |
| Backend | Firebase Cloud Functions | Server-side logic |
| Payments | Stripe | Payment processing |
| Email | Firebase mail extension or Resend | Transactional email |

### Brand Colors

| Name | Hex | Usage |
|------|-----|-------|
| Cream | `#D5D6C8` | Backgrounds |
| Dark Brown | `#4A3728` | Headings, primary text |
| Sage Green | `#6B7B5E` | Buttons, accents |
| Warm Gray | `#7A7A6E` | Body text |
| White | `#FFFFFF` | Cards, inputs |

---

## Folder Structure

```
maple-and-spruce/
├── apps/
│   └── maple-spruce/                 # Main Next.js app
│       ├── src/
│       │   ├── app/                  # Next.js App Router
│       │   │   ├── (public)/         # Public pages (no auth)
│       │   │   │   ├── page.tsx      # Home
│       │   │   │   ├── classes/      # Browse classes
│       │   │   │   ├── shop/         # Browse products
│       │   │   │   └── about/        # About page
│       │   │   ├── (customer)/       # Customer portal
│       │   │   │   ├── dashboard/    # Customer dashboard
│       │   │   │   ├── my-classes/   # Purchased classes
│       │   │   │   └── profile/      # Profile settings
│       │   │   ├── (admin)/          # Admin portal
│       │   │   │   ├── dashboard/    # Admin overview
│       │   │   │   ├── classes/      # Manage classes
│       │   │   │   ├── products/     # Manage inventory
│       │   │   │   ├── artists/      # Artist management
│       │   │   │   ├── teachers/     # Teacher management
│       │   │   │   └── payouts/      # Commission payouts
│       │   │   ├── api/              # API routes
│       │   │   │   ├── classes/
│       │   │   │   ├── products/
│       │   │   │   ├── payments/
│       │   │   │   ├── webhooks/
│       │   │   │   └── sync/         # External syncs (Etsy, Square)
│       │   │   └── layout.tsx
│       │   ├── components/           # App-specific components
│       │   ├── hooks/                # Custom hooks
│       │   ├── lib/                  # Utilities & helpers
│       │   │   ├── firebase/         # Firebase client setup
│       │   │   └── theme/            # MUI theme config
│       │   └── types/                # TypeScript types
│       └── package.json
├── packages/
│   ├── ui/                           # Shared UI components
│   │   └── src/
│   │       ├── theme.ts              # MUI theme with brand colors
│   │       └── ...
│   ├── domain/                       # Domain models (shared types)
│   │   └── src/
│   │       ├── artist.ts
│   │       ├── product.ts
│   │       ├── sale.ts
│   │       └── payout.ts
│   ├── firebase/                     # Firebase utilities
│   │   └── src/
│   │       ├── client.ts             # Firebase client init
│   │       ├── admin.ts              # Firebase admin SDK
│   │       └── repositories/
│   │           ├── artist.repository.ts
│   │           ├── product.repository.ts
│   │           └── sale.repository.ts
│   └── functions/                    # Cloud Functions
│       └── src/
│           ├── index.ts
│           └── handlers/
└── docs/
    ├── PATTERNS-AND-PRACTICES.md     # This file
    ├── REQUIREMENTS.md               # Business requirements
    └── DECISIONS.md                  # Architecture decisions
```

---

## State Management Patterns

### Pattern 1: Request State (Loading/Loaded/Error)

Never use boolean `isLoading`. Use discriminated unions:

```typescript
// packages/domain/src/request-state.ts
export type RequestState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: T }
  | { status: 'error'; error: string };

// Usage in component
const [artists, setArtists] = useState<RequestState<Artist[]>>({ status: 'idle' });

// Render based on state
{artists.status === 'loading' && <CircularProgress />}
{artists.status === 'error' && <Alert severity="error">{artists.error}</Alert>}
{artists.status === 'success' && <ArtistList artists={artists.data} />}
```

### Pattern 2: Form State Machine

For multi-step processes (checkout, registration):

```typescript
type CheckoutState =
  | { step: 'cart'; items: CartItem[] }
  | { step: 'info'; items: CartItem[]; info: CustomerInfo }
  | { step: 'payment'; items: CartItem[]; info: CustomerInfo }
  | { step: 'processing'; orderId: string }
  | { step: 'complete'; orderId: string; confirmationNumber: string }
  | { step: 'error'; message: string };
```

### Pattern 3: Server State with TanStack Query

Hooks in `libs/react/data` that fetch from a function use TanStack Query. `useArtists` is the
reference; the other hooks move over in #411. Write new hooks this way.

- **The cache is shared.** `DataProvider` (in `app/(admin)/layout.tsx`) holds it. Components using
  the same key share one request and one copy, and a write shows up in all of them.
- **Components still take `RequestState<T>`.** Convert with `useRequestState(query, message)`. Data
  that has loaded stays on screen if a later refresh fails.
- **Defaults are in `query-client.ts`** and favour fewer function calls: data is fresh for a minute,
  and returning to the browser tab does not refetch. A page opened later shows the cached data at
  once and refreshes it. Override `staleTime` per query where a minute is too old, such as money.
- **A button's own progress** (connecting Etsy, looking for conflicts) is a `useMutation` turned into
  a `RequestState` with `useActionState`.
- **After a write,** use `cachedList(queryClient, key)` (`add`, `replace`, `remove`, `reload`): it
  shows the saved change at once, then reloads so the list matches the server.
- **A write in another domain must refresh this one too.** Pages used to refetch when opened, which
  hid this. Anything that changes a product outside `useProducts` (a sale, a photo, Etsy, a sync
  conflict) calls `useRefreshProducts()`; add one like it per domain, with a spec for each caller.
- **Data that decides what somebody pays uses `useConfirmedRequestState`** with `staleTime: 0`. It is
  `loading` until the server answers after the page opens, and an `error` if a refresh fails, so a
  remembered rate or paid mark is never shown. Invoices are priced in the browser from the student's
  rate, which is why the student page uses `useStudents({ confirmed: true })`.
- **Where a button moves money based on what is shown,** use `useLiveRequestState`: confirmed, and
  `loading` again on every refresh. Gift cards use it.
- **Never cache something that spends like cash.** Gift card codes are plain calls, or a query with
  `gcTime: 0` for the print page.
- **`staleTime: 0` when nothing here can know it changed,** such as calendar events, which the server
  adds after a class or lesson is saved. The page shows what it has and always refreshes on opening.
- **`gcTime: 0` as well when an old answer would mislead,** such as whether a room is free
  (`useRoomWindows({ forBooking: true })`). It shows loading until the new answer arrives.
- **Sort and filter in `select`,** not in the write, so order does not change when a refresh lands.
- **Filters go in the key:** `['lessons', { studentId }]`.
- **The cache belongs to one user.** It is emptied on sign-out and replaced when the user changes.

```typescript
const query = useQuery({
  queryKey: ['artists'],
  queryFn: async () =>
    (await callRoute<GetArtistsRequest, GetArtistsResponse>('artists', 'getArtists', {})).artists,
  select: sortByName,
});
const artistsState = useRequestState(query, 'Failed to fetch artists');
```

- **Components with stories import from a narrow entry,** such as `@maple/react/data/room-schedule`,
  not `@maple/react/data`, which loads every data hook into each story and lowers measured coverage.

Specs render with `queryWrapper()` (`lib/testing/query-wrapper.tsx`) and wait for the result with
`waitFor`, since updates reach React a tick later. Storybook wraps every story in an empty cache. The Webflow widgets do not use this library.

---

## Data Access Patterns

### Repository Pattern with Firestore

Abstract Firestore access behind repository classes (like Mountain Sol):

```typescript
// packages/firebase/src/repositories/artist.repository.ts
import {
  collection,
  doc,
  getDocs,
  getDoc,
  addDoc,
  updateDoc,
  query,
  where,
  Timestamp
} from 'firebase/firestore';
import { db } from '../client';
import type { Artist, CreateArtistInput } from '@maple-spruce/domain';

const COLLECTION = 'artists';

export const ArtistRepository = {
  async findAll(): Promise<Artist[]> {
    const q = query(
      collection(db, COLLECTION),
      where('status', '==', 'active')
    );
    const snapshot = await getDocs(q);
    return snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    } as Artist));
  },

  async findById(id: string): Promise<Artist | null> {
    const docRef = doc(db, COLLECTION, id);
    const snapshot = await getDoc(docRef);
    if (!snapshot.exists()) return null;
    return { id: snapshot.id, ...snapshot.data() } as Artist;
  },

  async create(input: CreateArtistInput): Promise<Artist> {
    const data = {
      ...input,
      status: 'active',
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    };
    const docRef = await addDoc(collection(db, COLLECTION), data);
    return { id: docRef.id, ...data } as Artist;
  },

  async update(id: string, input: Partial<Artist>): Promise<void> {
    const docRef = doc(db, COLLECTION, id);
    await updateDoc(docRef, {
      ...input,
      updatedAt: Timestamp.now(),
    });
  },
};
```

### Why Repositories?

1. **Testability** - Mock the repository, not Firestore
2. **Single source of truth** - All Firestore queries in one place
3. **Type safety** - Return domain types, not raw Firestore docs
4. **Encapsulation** - Change database without touching components

---

## API & Backend Patterns

> **SOL Reference**: See [SOL-PATTERNS-REFERENCE.md#firebase-cloud-functions-architecture](./SOL-PATTERNS-REFERENCE.md#firebase-cloud-functions-architecture)

### API Route Structure

```typescript
// app/api/artists/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { ArtistRepository } from '@maple-spruce/firebase';
import { createArtistSchema } from '@maple-spruce/domain';
import { getServerSession } from '@/lib/auth';

export async function GET() {
  try {
    const artists = await ArtistRepository.findAll();
    return NextResponse.json(artists);
  } catch (error) {
    console.error('Failed to fetch artists:', error);
    return NextResponse.json(
      { error: 'Failed to fetch artists' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    // Auth check
    const session = await getServerSession();
    if (!session?.user?.isAdmin) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Validate input
    const body = await request.json();
    const parsed = createArtistSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid input', details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    // Create
    const artist = await ArtistRepository.create(parsed.data);
    return NextResponse.json(artist, { status: 201 });
  } catch (error) {
    console.error('Failed to create artist:', error);
    return NextResponse.json(
      { error: 'Failed to create artist' },
      { status: 500 }
    );
  }
}
```

### Cloud Functions (for complex operations)

```typescript
// packages/functions/src/handlers/generate-payouts.ts
import * as functions from 'firebase-functions';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';

export const generatePayouts = functions.https.onCall(async (data, context) => {
  // Auth check
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'Must be logged in');
  }

  const { month, year } = data;
  const db = getFirestore();

  // Get all sales for the period that aren't yet in a payout
  const startDate = new Date(year, month - 1, 1);
  const endDate = new Date(year, month, 0);

  const salesSnapshot = await db.collection('sales')
    .where('soldAt', '>=', Timestamp.fromDate(startDate))
    .where('soldAt', '<=', Timestamp.fromDate(endDate))
    .where('payoutId', '==', null)
    .get();

  // Group by artist and create payouts
  // ... (implementation)

  return { success: true, payoutsCreated: payoutCount };
});
```

---

## Firebase Cloud Functions

> **SOL Reference**: See [SOL-PATTERNS-REFERENCE.md#firebase-cloud-functions-architecture](./SOL-PATTERNS-REFERENCE.md#firebase-cloud-functions-architecture)

### Library-Per-Function Pattern

Following Mountain Sol's pattern, each Cloud Function should be its own Nx library for granular deployment:

```
libs/firebase/maple-functions/
├── create-artist/
│   ├── src/
│   │   ├── lib/create-artist.ts
│   │   └── index.ts
│   └── project.json
├── sync-etsy-products/
├── record-sale/
└── calculate-payout/
```

### Function Builder Pattern

Create a utility for consistent function structure:

```typescript
// libs/firebase/functions/src/functions.utility.ts
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { getFirestore } from 'firebase-admin/firestore';

export enum Role {
    Admin = 'admin',
}

interface FunctionOptions {
    requiredRole?: Role;
}

export function createFunction<TReq, TRes>(
    handler: (data: TReq, context: { uid?: string }) => Promise<TRes>,
    options?: FunctionOptions
) {
    return onCall(async (request) => {
        // Auth check
        if (options?.requiredRole) {
            if (!request.auth?.uid) {
                throw new HttpsError('unauthenticated', 'Must be logged in');
            }
            const isAdmin = await checkRole(request.auth.uid, options.requiredRole);
            if (!isAdmin) {
                throw new HttpsError('permission-denied', 'Insufficient permissions');
            }
        }

        return handler(request.data as TReq, { uid: request.auth?.uid });
    });
}

async function checkRole(uid: string, role: Role): Promise<boolean> {
    const db = getFirestore();
    const doc = await db.collection('admins').doc(uid).get();
    return doc.exists;
}
```

### Example Function Implementation

```typescript
// libs/firebase/maple-functions/create-artist/src/lib/create-artist.ts
import { createFunction, Role } from '@maple/firebase/functions';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import type { CreateArtistRequest, Artist } from '@maple/ts/api-types';

export const createArtist = createFunction<CreateArtistRequest, Artist>(
    async (data, context) => {
        const db = getFirestore();

        // Validation
        if (!data.name?.trim()) {
            throw new Error('Name is required');
        }
        if (!data.email?.trim()) {
            throw new Error('Email is required');
        }

        // Create document
        const artistData = {
            name: data.name.trim(),
            email: data.email.trim(),
            phone: data.phone?.trim() || null,
            commissionRate: data.commissionRate,
            status: 'active',
            notes: data.notes || null,
            createdAt: Timestamp.now(),
            updatedAt: Timestamp.now(),
        };

        const docRef = await db.collection('artists').add(artistData);

        return {
            id: docRef.id,
            ...artistData,
        } as Artist;
    },
    { requiredRole: Role.Admin }
);
```

### Shared API Types

```typescript
// libs/ts/firebase/api-types/src/artist.types.ts
export interface CreateArtistRequest {
    name: string;
    email: string;
    phone?: string;
    commissionRate: number;
    notes?: string;
}

export interface UpdateArtistRequest extends Partial<CreateArtistRequest> {
    id: string;
}
```

### Typed API Contract (ADR-041)

Every new router the admin app calls starts with a contract. Every router the admin app calls has one. The areas still on one function per call are next (#456, part 2).

`@maple/ts/firebase/api-contract` names a router's routes and types in one place:

```typescript
export const discountsApi = defineApi('discounts', {
  getDiscounts: route<GetDiscountsRequest, GetDiscountsResponse>(),
});

export const discounts = Functions.router(discountsApi, {
  getDiscounts: Functions.endpoint
    .requiringRole([Role.Admin, Role.MtTeacher])
    .asRoute(async (data, context) => { ... }), // types come from the contract
});
```

In the browser, a data hook builds its client from the same contract:

```typescript
const api = createClient(discountsApi, callRoute);
const { discounts } = await api.getDiscounts({ status });
```

A component that calls a route itself imports `callRoute` from `@maple/react/data/call-route`, which
does not load every data hook.

- A missing route, an extra one, or a wrong request or answer does not compile.
- Dates arrive as dates both ways. The data is sent as it always was, with a `__meta` list beside it
  that says which texts are dates. A page without the contract ignores the list.
- The list can only mark dates. A request whose list says anything else is refused.
- **Types refuse nothing at run time.** Keep checking input with the Vest suites.
- A page without the contract still sends dates as text, so a handler must accept both for now.
- **The server goes live first.** A server without the contract would store `__meta` as a field. The
  production deploy already runs in that order, so one pull request can hold both. Roll back the page first.

---

## Payment Processing

### Stripe Integration Pattern

Follow Mountain Sol's 3-layer architecture:

```
┌─────────────────────────────────────────────────────────────┐
│  LAYER 1: UI Component                                       │
│  - Stripe Elements for card input                            │
│  - Form validation before submit                             │
│  - Display payment status                                    │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  LAYER 2: API Route / Cloud Function                         │
│  - Validate request                                          │
│  - Create payment record in Firestore (status: pending)      │
│  - Call Stripe API                                           │
│  - Update payment record (status: complete/failed)           │
│  - Trigger confirmation email                                │
└─────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────┐
│  LAYER 3: Webhook Handler                                    │
│  - Handle async Stripe events                                │
│  - Update order status                                       │
│  - Handle refunds, disputes                                  │
└─────────────────────────────────────────────────────────────┘
```

---

## Authentication & Authorization

### Firebase Auth Pattern

```typescript
// lib/firebase/auth.ts
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  User
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { app, db } from './client';

const auth = getAuth(app);

export async function signIn(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email, password);
}

export async function signOut() {
  return firebaseSignOut(auth);
}

export function onAuthChange(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, callback);
}

export async function isAdmin(userId: string): Promise<boolean> {
  const adminDoc = await getDoc(doc(db, 'admins', userId));
  return adminDoc.exists();
}
```

### Auth Context

```typescript
// lib/firebase/auth-context.tsx
'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import { onAuthChange, isAdmin } from './auth';

interface AuthState {
  user: User | null;
  isAdmin: boolean;
  loading: boolean;
}

const AuthContext = createContext<AuthState>({
  user: null,
  isAdmin: false,
  loading: true,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    isAdmin: false,
    loading: true,
  });

  useEffect(() => {
    return onAuthChange(async (user) => {
      if (user) {
        const adminStatus = await isAdmin(user.uid);
        setState({ user, isAdmin: adminStatus, loading: false });
      } else {
        setState({ user: null, isAdmin: false, loading: false });
      }
    });
  }, []);

  return (
    <AuthContext.Provider value={state}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
```

---

## UI Component Patterns

### MUI Theme Setup

```typescript
// packages/ui/src/theme.ts
import { createTheme } from '@mui/material/styles';

export const theme = createTheme({
  palette: {
    primary: {
      main: '#6B7B5E', // Sage Green
      contrastText: '#FFFFFF',
    },
    secondary: {
      main: '#4A3728', // Dark Brown
      contrastText: '#FFFFFF',
    },
    background: {
      default: '#D5D6C8', // Cream
      paper: '#FFFFFF',
    },
    text: {
      primary: '#4A3728', // Dark Brown
      secondary: '#7A7A6E', // Warm Gray
    },
  },
  typography: {
    // Brand fonts mirror the live Webflow site. See docs/reference/webflow-design-system.md.
    fontFamily: 'Georgia, Times, "Times New Roman", serif',
    h1: {
      color: '#4A3728',
      fontFamily: 'Georgia, Times, "Times New Roman", serif',
      fontWeight: 700,
    },
    h2: {
      color: '#4A3728',
      fontFamily: 'Georgia, Times, "Times New Roman", serif',
      fontWeight: 700,
    },
    button: {
      fontFamily: 'Archivo, system-ui, -apple-system, sans-serif',
      textTransform: 'none',
    },
  },
  components: {
    MuiButton: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          borderRadius: 8,
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: 12,
        },
      },
    },
  },
});
```

### Using MUI Components

```typescript
// components/artist-card.tsx
import { Card, CardContent, Typography, Chip, Avatar, Box } from '@mui/material';
import type { Artist } from '@maple-spruce/domain';

interface ArtistCardProps {
  artist: Artist;
  onClick?: () => void;
}

export function ArtistCard({ artist, onClick }: ArtistCardProps) {
  return (
    <Card
      sx={{ cursor: onClick ? 'pointer' : 'default' }}
      onClick={onClick}
    >
      <CardContent>
        <Box display="flex" alignItems="center" gap={2} mb={2}>
          <Avatar>{artist.name[0]}</Avatar>
          <Box>
            <Typography variant="h6">{artist.name}</Typography>
            <Typography variant="body2" color="textSecondary">
              {artist.email}
            </Typography>
          </Box>
        </Box>
        <Chip
          label={`${(artist.commissionRate * 100).toFixed(0)}% commission`}
          size="small"
          color="primary"
          variant="outlined"
        />
      </CardContent>
    </Card>
  );
}
```

### Data Tables: `DataTable`

Tables use `DataTable` from `@maple/react/ui/data-table`: TanStack Table for sorting, pages and pinning, drawn
with MUI (#412). It is the only table library: Material React Table and MUI X `DataGrid` are gone (#88).

```tsx
import { DataTable, type DataTableColumn } from '@maple/react/ui/data-table';

const columns: DataTableColumn<Row>[] = [
  { accessorKey: 'dateMs', header: 'Date', size: 140, cell: ({ row }) => shortDate(row.original.date) },
  { id: 'actions', header: 'Actions', size: 180, enableSorting: false, meta: { align: 'right' }, cell: ... },
];

<DataTable
  label="Invoices and charges"
  rowsState={rowsState}
  columns={columns}
  getRowId={(row) => row.id}
  initialSort={{ id: 'dateMs', desc: false }}
  pinned={{ start: ['dateMs'], end: ['actions'] }}
  emptyMessage="No invoices yet."
/>
```

- **It takes a `RequestState`** and draws loading, error, empty and data itself.
- **Pin only what must not scroll away,** usually what names the row and its actions. The end side is
  pinned only when the table is wide enough; on a phone both sides would cover everything between.
- **Look at it scrolled hard right,** on desktop and phone widths. It is the only state where a
  pinning mistake shows, and no test catches it.
- **Sort on a number** (`dateMs`, `amountCents`) and format it in `cell`.
- **`cell` is a plain function, not a component,** so a re-render never closes a menu open in a row.
  Return a component if you need hooks.
- **Tick boxes** are a column of their own, with the tick-all box in `meta.headerContent`. See
  `EtsyImportTable`.
- **Allow for padding in `size`:** 32px of it is not usable. A 40px photo needs 76.
- **Hide history behind a switch** in `toolbar` by filtering the rows you pass in.

### Webflow Code Components: `shadowDomEmotionDecorator`

Decorate every code component with `shadowDomEmotionDecorator` from
`apps/webflow-components/src/lib/shadow-dom-emotion.tsx`, never with
`emotionShadowDomDecorator` from `@webflow/emotion-utils`.

Webflow server-renders each component into a `<code-island>` shadow root, and on the server
Emotion writes its styles as inline `<style>` tags. The browser render has no such tags, so with
Webflow's decorator every widget threw React #418 on load and was thrown away and rendered again.
Emotion only clears its server styles out of `document`, never out of a shadow root. Our
decorator moves them out of the hydrated tree when the component's module loads.

The first render must also match the server's, which has no URL and no `window`: read
`window.location` in an effect, not in `useState` (see `CancelRegistrationWidget`).
`shadow-dom-emotion.spec.tsx` hydrates a real server render; its fixture is refreshed with
`npx vitest run apps/webflow-components/src/lib/shadow-dom-emotion.ssr.spec.tsx -u`.

**Put the form in the server's HTML, not a spinner.** The class registration form does
(`apps/webflow-components/src/lib/instant-form.ts`): the "Spots Display" prop is bound to the CMS, so
the server knows the class is open and renders the real form, and the class replaces the stand-in
when it arrives. Four rules make that safe:

- **Keep one form mounted throughout.** Swapping a placeholder for the real form loses typing and focus.
- **Take over what was typed before React arrived.** React leaves it in the box but does not know it,
  and clears it on the next change.
- **Nothing browser-dependent until the data is in**, or React throws the server's HTML away.
- **Read first, start App Check after** (`getWidgetFunctions(env, { appCheck: 'later' })`, then
  `startAppCheck`). Once it is on, every call waits for reCAPTCHA. Public reads don't need a token.

---

## Error Handling

### API Error Format

```typescript
// lib/errors.ts
export class AppError extends Error {
  constructor(
    message: string,
    public statusCode: number = 500,
    public code?: string
  ) {
    super(message);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, public details?: Record<string, string[]>) {
    super(message, 400, 'VALIDATION_ERROR');
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string) {
    super(`${resource} not found`, 404, 'NOT_FOUND');
  }
}
```

### Error Boundary with MUI

```typescript
// components/error-boundary.tsx
'use client';

import { useEffect } from 'react';
import { Button, Typography, Box, Paper } from '@mui/material';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutlined';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <Box
      display="flex"
      justifyContent="center"
      alignItems="center"
      minHeight="400px"
    >
      <Paper sx={{ p: 4, textAlign: 'center', maxWidth: 400 }}>
        <ErrorOutlineIcon sx={{ fontSize: 48, color: 'error.main', mb: 2 }} />
        <Typography variant="h5" gutterBottom>
          Something went wrong
        </Typography>
        <Typography color="textSecondary" sx={{ mb: 3 }}>
          We're sorry, but something unexpected happened.
        </Typography>
        <Button variant="contained" onClick={reset}>
          Try again
        </Button>
      </Paper>
    </Box>
  );
}
```

### Failed background syncs email the studio

Firestore-triggered syncs to Webflow and Square catch their errors instead of
throwing, because a thrown error makes Cloud Functions retry the trigger and a
flapping API turns that into a loop. A swallowed error is invisible, though, so
every such catch block also calls `reportSyncFailure` from
`@maple/firebase/sync-alerts`:

```typescript
} catch (error) {
  console.error('Webflow sync error:', error);
  await reportSyncFailure({
    source: 'syncClassToWebflow',
    destination: 'Webflow',
    entityType: 'class',
    entityId: event.params.classId,
    entityLabel: (afterClass ?? beforeClass)?.name,
    error,
  });
}
```

In prod it writes a plain-text email to the `mail` collection, addressed to
`ADMIN_ALERT_EMAIL`. The deployed dev project only logs the failure, because dev
syncs fail routinely and the emails hid the prod ones. The emulator still queues
the email, so integration suites can assert it. It sends at most one
email per sync per record every 6 hours, counting the repeats in
`syncFailureAlerts`, and it never throws. Keep `entityLabel` to class, section
or category names; never put a customer's name in it (lesson invoices pass no
label for that reason).

A new sync trigger should do the same. Its spec mocks
`@maple/firebase/sync-alerts` and asserts the call on its error path.

---

## Validation Patterns

> **SOL Reference**: See [SOL-PATTERNS-REFERENCE.md#validation-patterns](./SOL-PATTERNS-REFERENCE.md#validation-patterns)

### Vest Validation Framework

Use [Vest](https://vestjs.dev/) for declarative validation that can be shared between client and server.

**Always use the local `staticSuite` (`libs/ts/validation/src/lib/static-suite.ts`), never Vest's `create` or `runStatic`.** A `staticSuite` is a pure function: each call builds a fresh suite and returns an independent result with no retained state. Vest's own suites are stateful, so results from earlier calls leak into later ones. That breaks reactive computeds in the client and bleeds one request's errors into the next in warm cloud function containers.

Vest 6 removed its `staticSuite` and points to `create(cb).runStatic(...)` instead, but `runStatic` is **not** isolated: a focused run (`only(field)`) still reports errors for unfocused fields from the previous call. The local helper keeps the Vest 5 behaviour, and `static-suite.spec.ts` pins it.

```typescript
// libs/ts/validation/src/artist.validation.ts
import { test, enforce, only } from 'vest';
import { staticSuite } from './static-suite';
import type { CreateArtistInput } from '@maple/ts/domain';

export const artistValidation = staticSuite(
  (data: Partial<CreateArtistInput>, field?: string | string[]) => {
    only(field); // Scope to one field (string) or a list of fields (string[])

    test('name', 'Name is required', () => {
        enforce(data.name).isNotBlank();
    });

    test('email', 'Email is required', () => {
        enforce(data.email).isNotBlank();
    });

    test('email', 'Email must be valid', () => {
        enforce(data.email).matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
    });

    test('defaultCommissionRate', 'Commission rate is required', () => {
        enforce(data.defaultCommissionRate).isNotNullish();
    });

    test('defaultCommissionRate', 'Commission rate must be between 0 and 1', () => {
        if (data.defaultCommissionRate !== undefined) {
            enforce(data.defaultCommissionRate).isBetween(0, 1);
        }
    });
  }
);
```

### Shared Validation Pattern (Client + Server)

**CRITICAL**: The same Vest validation suite must be used by both the frontend form and backend Cloud Function. This ensures:
1. Users see validation errors on form fields before submitting
2. Backend validates the same rules (defense in depth)
3. Error messages are consistent

**Frontend Form Pattern:**

```typescript
// ClassForm.tsx
import { classValidation } from '@maple/ts/validation';
import { useSignal, useComputed, useSignals } from '@maple/react/signals';

function ClassForm({ onSubmit }) {
  useSignals();

  // Form field signals
  const name = useSignal('');
  const description = useSignal('');
  const priceCents = useSignal(0);
  // ... all other fields

  // IMPORTANT: Pass ALL fields that the validation suite checks
  const validation = useComputed(() => {
    return classValidation({
      name: name.value,
      description: description.value,
      priceCents: priceCents.value,
      // ... ALL other fields - must match what backend sends
    });
  });

  // Only show errors after first submit attempt
  const showValidationErrors = useSignal(false);
  const errors = useComputed(() => {
    if (!showValidationErrors.value) return {};
    return validation.value.getErrors();
  });

  const getFieldError = (field: string) => errors.value[field]?.[0] ?? null;

  const handleSubmit = async () => {
    showValidationErrors.value = true;
    if (!validation.value.isValid()) return;

    await onSubmit(buildInput());
  };

  return (
    <TextField
      value={name.value}
      onChange={(e) => (name.value = e.target.value)}
      error={!!getFieldError('name')}
      helperText={getFieldError('name')}
    />
  );
}
```

**Backend Cloud Function — Create Pattern:**

```typescript
// create-class.ts
import {
  createAdminFunction,
  throwValidationError,
} from '@maple/firebase/functions';
import { classValidation } from '@maple/ts/validation';

export const createClass = createAdminFunction<CreateClassRequest, CreateClassResponse>(
  async (data) => {
    const result = classValidation(data);
    if (result.hasErrors()) {
      throwValidationError(result.getErrors());
    }

    // Server-only validations (uniqueness, referential integrity, etc.)
    const existing = await Repository.findByEmail(data.email);
    if (existing) {
      throw new Error(`An item with email ${data.email} already exists`);
    }

    return await Repository.create(data);
  }
);
```

**Backend Cloud Function — Update (Partial) Pattern:**

Partial updates validate only the fields the caller sent, using the existing record as context for cross-field rules. Always gate on `hasErrors()` — when `only()` scopes validation to a subset of fields, the top-level `isValid()` is unreliable because skipped fields report as invalid at the per-field level.

```typescript
// update-class.ts
import {
  createAdminFunction,
  throwInvalidArgument,
  throwNotFound,
  throwValidationError,
} from '@maple/firebase/functions';
import { classValidation } from '@maple/ts/validation';

export const updateClass = createAdminFunction<UpdateClassRequest, UpdateClassResponse>(
  async (data) => {
    if (!data.id) {
      throwInvalidArgument('Class ID is required');
    }

    const existing = await Repository.findById(data.id);
    if (!existing) {
      throwNotFound('Class', data.id);
    }

    const fields = Object.keys(data).filter((key) => key !== 'id');
    if (fields.length > 0) {
      // Merge existing + data so cross-field rules (e.g. discount type-conditional)
      // have context. Pass `fields` to only() so unrelated required checks don't
      // fail a partial update.
      const result = classValidation({ ...existing, ...data }, fields);
      if (result.hasErrors()) {
        throwValidationError(result.getErrors());
      }
    }

    return await Repository.update(data);
  }
);
```

**Common Mistake to Avoid:**

```typescript
// BAD: Form validation doesn't include all fields
const validation = useComputed(() => {
  return instructorValidation({
    name: name.value,
    email: email.value,
    // MISSING: payRate, payRateType - backend validates these!
  });
});

// GOOD: Form validation includes ALL fields
const validation = useComputed(() => {
  return instructorValidation({
    name: name.value,
    email: email.value,
    payRate: payRate.value,         // Include even if optional
    payRateType: payRateType.value, // Include even if optional
  });
});
```

### Backend-Only Validations

Some validations can only happen on the backend (e.g., uniqueness checks, referential integrity). These errors appear in the form's general error alert, not on individual fields. Examples:

- "An artist with email X already exists"
- "Instructor not found"
- "Category is in use and cannot be deleted"

### Opening a Create Form From a Link (`?new=1`)

The admin sidebar's **Create** menu links to a page with its create form already open:
`/classes?new=1`, `/events?new=1`, `/students?new=1`. A page that supports it calls
`useCreateIntent` from `apps/maple-spruce/src/components/layout`:

```typescript
const handleOpenForm = useCallback((item?: Thing) => { ... }, []);
useCreateIntent(() => handleOpenForm());
```

The hook runs the handler once and then `router.replace`s the param away, so a refresh or
Back doesn't reopen the form. Pass `ready` when the page must load something before it knows
whether creating is allowed (Students waits for instructors; with none, it drops the intent
instead of opening a form that can't save).

To add a Create entry: add it to `CREATE_ACTIONS` in `nav-groups.tsx` with `createIntentHref`,
call the hook on the page, and give it roles that both the page (nav role map) and the create
function (`requiringRole`) allow. `nav-groups.spec.ts` fails if an action's roles can't open
its page.

### Form State Machine

Use discriminated unions for form submission state:

```typescript
type FormState =
    | { status: 'idle' }
    | { status: 'submitting' }
    | { status: 'success'; data: Artist }
    | { status: 'error'; message: string };

const [formState, setFormState] = useState<FormState>({ status: 'idle' });

const handleSubmit = async (data: ArtistFormData) => {
    // Validate first
    const validation = artistValidation(data);
    if (validation.hasErrors()) {
        setFormState({ status: 'error', message: 'Please fix validation errors' });
        return;
    }

    setFormState({ status: 'submitting' });
    try {
        const result = await createArtist(data);
        setFormState({ status: 'success', data: result });
    } catch (error) {
        setFormState({ status: 'error', message: error.message });
    }
};
```

---

## Dates and Clock Changes

A calendar day is not always 24 hours. The studio is in America/New_York, so one Sunday a
year is 25 hours long (fall back) and one is 23 (spring forward). Adding `24 * 60 * 60 * 1000`
to a local midnight, or `7 * 24h` to a lesson time, is wrong on those days:

- My Week labelled Monday "11/1" in the Nov 1 2026 week (#302).
- A 4:00 PM weekly series was created at 3:00 PM after the fall-back (#304).

| To do this | Use |
|---|---|
| Step calendar days in the viewer's local time (labels, week columns) | `addLocalDays`, `startOfLocalWeek` |
| Same wall-clock time N weeks later, in the studio's timezone (lessons) | `addWeeksOnWallClock` |
| Weekday / minutes of a moment in the studio's timezone | `weekdayIndexInZone`, `minutesOfDayInZone` |

All of these are in `@maple/ts/domain`. A real duration ("3 days ago", "the last 7 days") is
fine as milliseconds.

**Gates.** CI's runner is UTC, which has no daylight saving, so none of this could fail there.
Now:

- the Unit Tests job runs the suite a second time with `TZ=America/New_York`;
- Storybook play tests render in `America/New_York` (`vitest.storybook.config.mts`);
- The linter flags the 24-hour shortcut in browser code (`maple/no-day-as-24-hours` in
  `tools/oxlint-maple-plugin.mjs`).
  Disable it on the line with a reason when it really is a duration.

When a test involves dates, include a week that crosses Nov 1 2026 or Mar 14 2027.

**Seeds.** A seeded future lesson at `now + N days` keeps the run's own clock time, so for
part of every day it lands on some other student's weekly time and the server refuses a
booking as a room clash (the Hope "Book 4 lessons" e2e failed every afternoon from 3:30 to
4:30 PM Eastern). Put future lessons at a fixed studio wall-clock time (`studioTime` in
`apps/maple-spruce-e2e/src/student-management-seed.ts`), and give each student its own slot.

---

## Testing Strategy

### Testing Requirements (Way of Working)

**ALWAYS write tests when:**
- Adding new helper functions or utilities (unit tests)
- Adding new domain logic (unit tests)
- Adding new validation suites (unit tests)
- Adding new React components (Storybook stories)
- Fixing bugs (add test that would have caught the bug)

**Test files go alongside source files:**
```
libs/ts/domain/src/lib/
├── artist.ts           # Source
├── artist.spec.ts      # Tests
├── product.ts          # Source
├── product.spec.ts     # Tests
```

**Run tests before creating PRs:**
```bash
pnpm test                       # nx run-many -t test (every project, cached)
pnpm exec nx affected -t test   # only projects affected by your change
pnpm exec nx test domain        # one library
pnpm exec nx test validation    # validation suites
```

**CI runs tests automatically** - PRs with failing tests won't be merged.

### Overview

The project uses a multi-layered testing approach:

| Layer | Tool | Purpose |
|-------|------|---------|
| Component Testing | Storybook + Vitest | Visual testing, interaction tests, accessibility |
| Unit Testing | Vitest | Pure logic, validation, utilities |
| E2E Testing | Playwright | Full user flows |

### Storybook Component Testing

Storybook serves as both documentation and testing infrastructure.

**Running Storybook locally:**
```bash
npx nx run maple-spruce:storybook
# Opens http://localhost:6006
```

**Building Storybook:**
```bash
npx nx run maple-spruce:build-storybook
```

**Story structure:**
```typescript
// ComponentName.stories.tsx
import type { Meta, StoryObj } from '@storybook/react';
import { fn } from 'storybook/test';
import { ComponentName } from './ComponentName';

const meta = {
  component: ComponentName,
  title: 'Category/ComponentName',
  parameters: { layout: 'centered' },
  args: {
    onClick: fn(),
  },
} satisfies Meta<typeof ComponentName>;

export default meta;
type Story = StoryObj<typeof ComponentName>;

export const Default: Story = {
  args: {
    // default props
  },
};
```

**Mock data fixtures:**
Located in `apps/maple-spruce/.storybook/fixtures/`
- `artists.ts` - Mock Artist data
- `categories.ts` - Mock Category data
- `products.ts` - Mock Product data

**Firebase mocks:**
Located in `apps/maple-spruce/.storybook/mocks/firebase.ts`

### Unit Tests (Vitest)

For pure logic (validation, utilities):

```typescript
// libs/ts/validation/src/lib/__tests__/artist.validation.spec.ts
import { describe, it, expect } from 'vitest';
import { artistValidation } from '../artist.validation';

describe('artist validation', () => {
  it('requires name', () => {
    const result = artistValidation({ email: 'test@test.com' });
    expect(result.hasErrors('name')).toBe(true);
  });
});
```

### E2E Tests (Playwright)

Located in `apps/maple-spruce-e2e/`

```typescript
// apps/maple-spruce-e2e/src/admin-artists.spec.ts
import { test, expect } from '@playwright/test';

test('admin can create an artist', async ({ page }) => {
  await page.goto('/login');
  // ... test implementation
});
```

### Visual Regression

There is no hosted visual-regression service. Chromatic was removed in 2026-09 because the
free snapshot quota kept running out. Storybook `play` tests in CI
(`vitest.storybook.config.mts`) cover render and interaction; check how a change looks in
local Storybook or Chrome (see `.claude/rules/verification.md`).

---

## Third-Party Services

### When to Use Third-Party vs. Build

| Need | Build Custom | Use Third-Party |
|------|--------------|-----------------|
| Artist/product tracking | ✅ Core business logic | |
| Payment processing | | ✅ Stripe |
| Calendar booking (future) | | ✅ Cal.com |
| Email sending | | ✅ Firebase mail or Resend |
| Etsy sync | ✅ Custom integration | |
| POS sync (future) | ✅ Custom integration | ✅ Square API |

### Square Catalog API Patterns

The Square Catalog API has specific patterns that differ from typical REST APIs.

#### Variation Location

When fetching a catalog item with `includeRelatedObjects: true`, the variation may be in two places:

```typescript
const response = await client.catalog.object.get({
  objectId: itemId,
  includeRelatedObjects: true,
});

// Check BOTH locations for the variation
let variation = response.relatedObjects?.find(obj => obj.id === variationId);
if (!variation) {
  variation = response.object?.itemData?.variations?.find(v => v.id === variationId);
}
```

#### batchUpsert Structure

When updating items with variations, **nest variations inside the item** - do NOT send them as separate objects:

```typescript
// WRONG - causes "Duplicate object" error
await client.catalog.batchUpsert({
  batches: [{
    objects: [
      { type: 'ITEM', id: itemId, itemData: {...} },
      { type: 'ITEM_VARIATION', id: variationId, ... }  // DUPLICATE!
    ]
  }]
});

// CORRECT - nest variation inside item
await client.catalog.batchUpsert({
  batches: [{
    objects: [{
      type: 'ITEM',
      id: itemId,
      version: BigInt(catalogVersion),
      itemData: {
        ...itemData,
        variations: [{
          type: 'ITEM_VARIATION',
          id: variationId,
          version: variationVersion,
          itemVariationData: {...}
        }]
      }
    }]
  }]
});
```

#### Optimistic Locking

Square uses version fields for concurrency control:

```typescript
// Always include version when updating
{
  type: 'ITEM',
  id: itemId,
  version: BigInt(catalogVersion),  // From previous fetch
  itemData: {...}
}
```

#### Webhook Signature Verification

Webhook URLs must match **exactly** what's registered in Square Dashboard. Use the `cloudfunctions.net` format:

```
https://us-east4-{project}.cloudfunctions.net/squareWebhook
```

NOT the Cloud Run URL format (`https://squarewebhook-xxx.a.run.app`).

### Etsy Integration Pattern

```typescript
// lib/integrations/etsy.ts
const ETSY_API_BASE = 'https://api.etsy.com/v3';

export const EtsyClient = {
  async getListings(shopId: string): Promise<EtsyListing[]> {
    const res = await fetch(
      `${ETSY_API_BASE}/application/shops/${shopId}/listings/active`,
      {
        headers: {
          'x-api-key': process.env.ETSY_API_KEY!,
        },
      }
    );
    const data = await res.json();
    return data.results;
  },

  async getReceipts(shopId: string): Promise<EtsyReceipt[]> {
    // Get recent orders
    const res = await fetch(
      `${ETSY_API_BASE}/application/shops/${shopId}/receipts`,
      {
        headers: {
          'x-api-key': process.env.ETSY_API_KEY!,
          'Authorization': `Bearer ${process.env.ETSY_ACCESS_TOKEN}`,
        },
      }
    );
    const data = await res.json();
    return data.results;
  },
};
```

---

## Quick Reference

### File Naming Conventions

- Components: `kebab-case.tsx` (e.g., `artist-card.tsx`)
- Hooks: `use-kebab-case.ts` (e.g., `use-artists.ts`)
- Types: `kebab-case.ts` (e.g., `artist.ts`)
- API routes: `route.ts` in folder structure
- Tests: `*.test.ts` or `*.spec.ts`

### Import Aliases

```typescript
// tsconfig.json paths
"@/*": ["./src/*"]
"@maple-spruce/ui": ["../../packages/ui/src"]
"@maple-spruce/domain": ["../../packages/domain/src"]
"@maple-spruce/firebase": ["../../packages/firebase/src"]
```

### Local Development Environment

**Key principle: Use production Firebase services, run only functions locally.**

The project is configured to connect directly to production Firebase services (Auth, Firestore, Storage) during local development. Only the Cloud Functions emulator runs locally.

```bash
# Start local development
npm run dev              # Next.js app on localhost:3000
npx nx build functions   # Build functions
firebase emulators:start # Functions emulator on localhost:5001
```

**Why this approach:**
- Simpler setup - no seed data or emulator state management
- Real data for testing - see actual artists, products, etc.
- Firebase CLI handles authentication automatically via `firebase login`
- Single source of truth - no sync issues between local and production data

**firebase.json emulators configuration:**
```json
{
  "emulators": {
    "functions": {
      "port": 5001
    },
    "ui": {
      "enabled": true,
      "port": 4000
    },
    "singleProjectMode": true
  }
}
```

### FirebaseProject Utility

Use `FirebaseProject` from `@maple/firebase/functions` for project-aware resource access:

```typescript
import { FirebaseProject } from '@maple/firebase/functions';
import admin from 'firebase-admin';

// Storage bucket (auto-detects project)
const bucket = admin.storage().bucket(FirebaseProject.storageBucket);

// Function URLs (for webhooks, callbacks)
const webhookUrl = FirebaseProject.functionUrl('squareWebhook');

// Environment checks
if (FirebaseProject.isDev) {
  console.log('Running in dev project');
}
```

**Available properties:**
- `FirebaseProject.projectId` - Current project ID (`maple-and-spruce` or `maple-and-spruce-dev`)
- `FirebaseProject.storageBucket` - Storage bucket name (`{project-id}.firebasestorage.app`)
- `FirebaseProject.functionsBaseUrl` - Functions base URL (`https://us-east4-{project-id}.cloudfunctions.net`)
- `FirebaseProject.functionUrl(name)` - Full URL for a specific function
- `FirebaseProject.isDev` / `FirebaseProject.isProd` - Environment checks

**Detection order:**
1. `GCLOUD_PROJECT` - Set by Cloud Functions runtime
2. `FIREBASE_CONFIG.projectId` - Set by Firebase emulator
3. Falls back to prod (safe default for deployed functions)

### Environment Variables

**No `.env.local` required for local development.** Firebase client config is hardcoded in `libs/ts/firebase/firebase-config/` for both dev and prod environments. Environment detection is automatic based on hostname.

Cloud Functions secrets (Square tokens, etc.) are managed per-project in Firebase - see [AGENTS.md](../.claude/AGENTS.md#per-project-secrets-pattern).

---

## Dependencies

### Required for Phase 1

Add these dependencies to support the patterns above:

```bash
# Form validation
npm install vest

# Server state management
npm install @tanstack/react-query

# UI components (already have MUI base)
npm install @mui/x-data-grid @mui/x-date-pickers

# Date handling
npm install date-fns

# Firebase Functions v2
npm install firebase-functions@latest
```

### package.json Additions

```json
{
  "dependencies": {
    "vest": "^6.3.4",
    "@tanstack/react-query": "^5.108.9",
    "@mui/x-data-grid": "^7.0.0",
    "@mui/x-date-pickers": "^7.0.0",
    "date-fns": "^3.0.0",
    "firebase-functions": "^7.0.0"
  },
  "devDependencies": {
    "vitest": "^2.0.0",
    "@testing-library/react": "^16.0.0"
  }
}
```

### SOL Dependencies Reference

These are the key dependencies from Mountain Sol that inform our choices:

| SOL Dependency | Version | Maple Equivalent |
|----------------|---------|------------------|
| `vest` | ^6.3.4 | vest ^5.4.6 |
| `@ngrx/component-store` | ^20.x | @tanstack/react-query |
| `primeng` / `primereact` | ^17.x | MUI components |
| `firebase` | ^11.x | firebase ^12.x |
| `firebase-functions` | ^7.x | firebase-functions ^7.x |
| `@reduxjs/toolkit` | ^2.x | (optional - for complex state) |

---

## Quick Reference

### Pattern Checklist

When building a new feature, ensure:

- [ ] Use `RequestState<T>` for async data, not boolean flags
- [ ] Create repository for Firestore access
- [ ] Add Vest validation suite for forms
- [ ] Use MUI theme colors, not hardcoded hex
- [ ] Create types in `@maple/ts/domain`
- [ ] Add API types in `@maple/ts/api-types`
- [ ] Follow library-per-function for Cloud Functions

### File Locations

| Type | Location |
|------|----------|
| Domain types | `libs/ts/domain/src/` |
| API types | `libs/ts/firebase/api-types/src/` |
| Validation | `libs/ts/validation/src/` |
| Repositories | `libs/firebase/database/src/` |
| Cloud Functions | `libs/firebase/maple-functions/*/` |
| React hooks | `apps/maple-spruce/src/hooks/` |
| Components | `apps/maple-spruce/src/components/` |

---

*Last updated: 2026-01-19*

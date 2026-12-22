import { QueryCache, QueryClient } from '@tanstack/react-query';

/** How long fetched data counts as fresh. Within it, a page reuses the cache and makes no request. */
export const DEFAULT_STALE_TIME_MS = 60_000;

/** How long unused data is kept, so returning to a page shows it at once while it refreshes. */
const UNUSED_DATA_KEPT_MS = 30 * 60_000;

/**
 * Failures worth one more try: a cold or restarting function, or a dropped
 * connection (which the Firebase SDK reports as `internal`). Anything else,
 * such as `permission-denied`, would only fail again.
 */
const TRANSIENT_CODES = ['functions/internal', 'functions/unavailable'];

function isTransient(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && TRANSIENT_CODES.includes(code);
}

/** The admin app's query defaults. Every request is a billed function call, so they lean on the cache. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        console.error(`Failed to load ${JSON.stringify(query.queryKey)}:`, error);
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_TIME_MS,
        gcTime: UNUSED_DATA_KEPT_MS,
        // Switching browser tabs is constant at the shop counter; it should not call functions.
        refetchOnWindowFocus: false,
        // Nor should a wifi blip: a reload that fails would replace a refund in progress with an error.
        refetchOnReconnect: false,
        retry: (failureCount, error) => failureCount < 1 && isTransient(error),
        // The default pauses while offline, which would leave a skeleton up
        // (or a Save button spinning) with no explanation. Fail with an error instead.
        networkMode: 'always',
      },
      mutations: { networkMode: 'always' },
    },
  });
}

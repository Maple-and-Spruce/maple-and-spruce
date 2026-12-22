import { useMemo } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { errorMessageFor, type RequestState } from '@maple/ts/domain';

/**
 * A query's result as the `RequestState` our components render.
 *
 * Once data has loaded it stays on screen: if a background refresh fails, the
 * state is still `success` with the last good data. The object only changes
 * when the state does, so it is safe in dependency arrays.
 */
export function useRequestState<T>(
  query: UseQueryResult<T>,
  fallbackMessage: string
): RequestState<T> {
  const { data, error, isEnabled } = query;
  return useMemo((): RequestState<T> => {
    if (data !== undefined) return { status: 'success', data };
    if (error) {
      return { status: 'error', error: errorMessageFor(error, fallbackMessage) };
    }
    return isEnabled ? { status: 'loading' } : { status: 'idle' };
  }, [data, error, isEnabled, fallbackMessage]);
}

import { useMemo } from 'react';
import type { UseMutationResult, UseQueryResult } from '@tanstack/react-query';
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

/**
 * The same, for data that decides what somebody pays.
 *
 * Nothing remembered from an earlier visit counts: it is `loading` until the
 * server has answered since this component mounted. If a later refresh fails
 * it is an `error`, not the last good data, so a price or a paid mark on
 * screen is never one we could not confirm.
 */
export function useConfirmedRequestState<T>(
  query: UseQueryResult<T>,
  fallbackMessage: string
): RequestState<T> {
  const { data, error, isEnabled, isFetchedAfterMount } = query;
  return useMemo((): RequestState<T> => {
    if (!isEnabled) return { status: 'idle' };
    if (!isFetchedAfterMount) return { status: 'loading' };
    if (error) {
      return { status: 'error', error: errorMessageFor(error, fallbackMessage) };
    }
    return data === undefined ? { status: 'loading' } : { status: 'success', data };
  }, [data, error, isEnabled, isFetchedAfterMount, fallbackMessage]);
}

const LOADING = { status: 'loading' } as const;

/**
 * Confirmed, and `loading` again during every refresh.
 *
 * For a screen whose buttons move money based on what it shows: after a
 * refund, the old balance and its Refund button must not linger while the new
 * ones are on their way.
 */
export function useLiveRequestState<T>(
  query: UseQueryResult<T>,
  fallbackMessage: string
): RequestState<T> {
  const confirmed = useConfirmedRequestState(query, fallbackMessage);
  return query.isEnabled && query.isFetching ? LOADING : confirmed;
}

/** The same for something a button does: `idle` until it is first run. */
export function useActionState<T, V>(
  mutation: UseMutationResult<T, Error, V>,
  fallbackMessage: string
): RequestState<T> {
  const { status, data, error } = mutation;
  return useMemo((): RequestState<T> => {
    if (status === 'success') return { status, data: data as T };
    if (status === 'error') {
      return { status, error: errorMessageFor(error, fallbackMessage) };
    }
    return { status: status === 'pending' ? 'loading' : 'idle' };
  }, [status, data, error, fallbackMessage]);
}

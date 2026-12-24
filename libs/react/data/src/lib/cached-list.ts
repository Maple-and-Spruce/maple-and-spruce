import type { QueryClient, QueryKey } from '@tanstack/react-query';

function listEdits<T extends { id: string }>(
  change: (edit: (items: T[]) => T[]) => void,
  reload: () => Promise<void>
) {
  return {
    /** Reloads the lists on screen; resolves when they have. */
    reload,
    add: (item: T) => change((items) => [item, ...items]),
    replace: (item: T) =>
      change((items) => items.map((i) => (i.id === item.id ? item : i))),
    remove: (id: string) => change((items) => items.filter((i) => i.id !== id)),
    replaceAll: (items: T[]) => change(() => items),
  };
}

/**
 * Edits to a cached list after a write.
 *
 * Each one shows the saved change at once in every component using the list,
 * then reloads it, so what stays on screen is what the server has. The reload
 * also replaces any older request still on its way.
 *
 * @param key     the list on screen
 * @param family  every list the write could affect, when `key` has filters in it
 */
export function cachedList<T extends { id: string }>(
  queryClient: QueryClient,
  key: QueryKey,
  family: QueryKey = key
) {
  const reload = () => queryClient.invalidateQueries({ queryKey: family });
  return listEdits<T>((edit) => {
    queryClient.setQueryData<T[]>(key, (items) => items && edit(items));
    void reload();
  }, reload);
}

/** The same for a list that arrives with something beside it, such as counts. */
export function cachedListIn<T extends { id: string }, Field extends string>(
  queryClient: QueryClient,
  key: QueryKey,
  field: Field,
  family: QueryKey = key
) {
  const reload = () => queryClient.invalidateQueries({ queryKey: family });
  return listEdits<T>((edit) => {
    queryClient.setQueryData<Record<Field, T[]>>(
      key,
      (page) => page && { ...page, [field]: edit(page[field]) }
    );
    void reload();
  }, reload);
}

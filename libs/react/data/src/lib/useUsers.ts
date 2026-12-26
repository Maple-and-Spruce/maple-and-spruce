'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RequestStateUtil } from '@maple/ts/domain';
import type {
  AppUser,
  ScopedUserRole,
} from '@maple/ts/domain';
import { createClient, peopleApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const api = createClient(peopleApi, callRoute);

function withAdmin(users: AppUser[], uid: string, isAdmin: boolean): AppUser[] {
  return users.map((u) => (u.uid === uid ? { ...u, isAdmin } : u));
}

function withRoleAdded(
  users: AppUser[],
  uid: string,
  role: ScopedUserRole
): AppUser[] {
  return users.map((u) =>
    u.uid === uid && !u.roles.includes(role)
      ? { ...u, roles: [...u.roles, role] }
      : u
  );
}

function withRoleRemoved(
  users: AppUser[],
  uid: string,
  role: ScopedUserRole
): AppUser[] {
  return users.map((u) =>
    u.uid === uid ? { ...u, roles: u.roles.filter((r) => r !== role) } : u
  );
}

const USERS_KEY = ['users'];

/**
 * Every Firebase Auth user with their roles, and the calls that grant and
 * revoke them (admin).
 */
export function useUsers() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: USERS_KEY,
    queryFn: () => api.listUsers({}),
  });
  const pageState = useRequestState(query, 'Failed to fetch users');

  const writes = useMemo(() => {
    /** Shows the change at once, then reloads to match the server. */
    const change = (edit: (users: AppUser[]) => AppUser[]) => {
      queryClient.setQueryData<{ users: AppUser[]; hasMore: boolean }>(
        USERS_KEY,
        (page) => page && { ...page, users: edit(page.users) }
      );
      void queryClient.invalidateQueries({ queryKey: USERS_KEY });
    };
    return {
      grantAdmin: async (uid: string): Promise<void> => {
        await api.grantAdminRole({ uid });
        change((users) => withAdmin(users, uid, true));
      },
      revokeAdmin: async (uid: string): Promise<void> => {
        await api.revokeAdminRole({ uid });
        change((users) => withAdmin(users, uid, false));
      },
      grantRole: async (uid: string, role: ScopedUserRole): Promise<void> => {
        await api.grantRole({ uid, role });
        change((users) => withRoleAdded(users, uid, role));
      },
      revokeRole: async (uid: string, role: ScopedUserRole): Promise<void> => {
        await api.revokeRole({ uid, role });
        change((users) => withRoleRemoved(users, uid, role));
      },
    };
  }, [queryClient]);

  return {
    usersState: useMemo(
      () => RequestStateUtil.map(pageState, (page) => page.users),
      [pageState]
    ),
    hasMore: pageState.status === 'success' && pageState.data.hasMore,
    ...writes,
  };
}

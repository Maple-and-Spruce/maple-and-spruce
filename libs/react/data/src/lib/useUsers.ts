'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RequestStateUtil } from '@maple/ts/domain';
import type {
  AppUser,
  ScopedUserRole,
} from '@maple/ts/domain';
import type {
  GetUsersRequest,
  GetUsersResponse,
  GrantAdminRoleRequest,
  GrantAdminRoleResponse,
  RevokeAdminRoleRequest,
  RevokeAdminRoleResponse,
  GrantRoleRequest,
  GrantRoleResponse,
  RevokeRoleRequest,
  RevokeRoleResponse,
} from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

/**
 * httpsCallable serializes the response to JSON, so server-side `Date`
 * fields arrive as ISO strings even though the typed surface still says
 * `Date`. Hydrate them at the boundary so consumers can call `.getTime()`,
 * `toLocaleDateString()`, etc. without the type lying.
 */
function toDate(value: unknown): Date | undefined {
  if (value === null || value === undefined) return undefined;
  if (value instanceof Date) return value;
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed;
  }
  return undefined;
}

function hydrateUser(raw: AppUser): AppUser {
  return {
    ...raw,
    createdAt: toDate(raw.createdAt) ?? new Date(0),
    lastSignInAt: toDate(raw.lastSignInAt),
  };
}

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
    queryFn: async () => {
      const { users, hasMore } = await callRoute<GetUsersRequest, GetUsersResponse>(
        'people', 'listUsers', {}
      );
      return { users: users.map(hydrateUser), hasMore };
    },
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
        await callRoute<GrantAdminRoleRequest, GrantAdminRoleResponse>(
          'people', 'grantAdminRole', { uid }
        );
        change((users) => withAdmin(users, uid, true));
      },
      revokeAdmin: async (uid: string): Promise<void> => {
        await callRoute<RevokeAdminRoleRequest, RevokeAdminRoleResponse>(
          'people', 'revokeAdminRole', { uid }
        );
        change((users) => withAdmin(users, uid, false));
      },
      grantRole: async (uid: string, role: ScopedUserRole): Promise<void> => {
        await callRoute<GrantRoleRequest, GrantRoleResponse>('people', 'grantRole', { uid, role });
        change((users) => withRoleAdded(users, uid, role));
      },
      revokeRole: async (uid: string, role: ScopedUserRole): Promise<void> => {
        await callRoute<RevokeRoleRequest, RevokeRoleResponse>(
          'people', 'revokeRole', { uid, role }
        );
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

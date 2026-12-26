'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CraftClubMember,
  CraftClubMemberStatus,
} from '@maple/ts/domain';
import type {
  ApproveCraftClubMemberRequest,
  UpdateCraftClubMemberRequest,
} from '@maple/ts/firebase/api-types';
import {
  craftClubApi,
  craftClubSubscriptionsApi,
  createClient,
} from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';
import { useConfirmedRequestState } from './use-request-state';

const api = createClient(craftClubApi, callRoute);
const subscriptions = createClient(craftClubSubscriptionsApi, callRoute);

const MEMBERS_KEY = ['craftClubMembers'];

export type CraftClubSubscriptionAction = 'pause' | 'resume' | 'cancel';

const ACTIONS = {
  pause: subscriptions.adminPauseCraftClubSubscription,
  resume: subscriptions.adminResumeCraftClubSubscription,
  cancel: subscriptions.adminCancelCraftClubSubscription,
} satisfies Record<CraftClubSubscriptionAction, unknown>;

export interface UseCraftClubMembersFilters {
  status?: CraftClubMemberStatus;
}

/**
 * Craft Club members, and approving, pausing and cancelling them.
 *
 * After a save the row on screen becomes the server's reply and the list is
 * not reloaded, so a status filter does not whisk away a member just changed.
 * Lists loaded under other filters get the new row too, then reload.
 */
export function useCraftClubMembers({ status }: UseCraftClubMembersFilters = {}) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...MEMBERS_KEY, { status }],
    queryFn: async () => (await api.getCraftClubMembers({ status })).members,
    // Members join and cancel from the website, and Square reports payments.
    staleTime: 0,
  });

  const writes = useMemo(() => {
    const key = [...MEMBERS_KEY, { status }];
    const saved = async (member: CraftClubMember): Promise<CraftClubMember> => {
      // An older load still on its way must not undo this.
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData<CraftClubMember[]>(key, (members) => {
        if (!members) return members;
        return members.some((m) => m.id === member.id)
          ? members.map((m) => (m.id === member.id ? member : m))
          : [member, ...members];
      });
      const otherLists = {
        queryKey: MEMBERS_KEY,
        predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
          (queryKey[1] as UseCraftClubMembersFilters).status !== status,
      };
      queryClient.setQueriesData<CraftClubMember[]>(otherLists, (members) =>
        members?.map((m) => (m.id === member.id ? member : m))
      );
      void queryClient.invalidateQueries(otherLists);
      return member;
    };

    return {
      approveMember: async (input: ApproveCraftClubMemberRequest) =>
        saved((await api.approveCraftClubMember(input)).member),
      updateMember: async (input: UpdateCraftClubMemberRequest) =>
        saved((await api.updateCraftClubMember(input)).member),
      subscriptionAction: async (action: CraftClubSubscriptionAction, id: string) =>
        saved((await ACTIONS[action]({ id })).member),
    };
  }, [queryClient, status]);

  return {
    // Confirmed: it says who is being charged, and offers to stop it.
    membersState: useConfirmedRequestState(query, 'Failed to fetch members'),
    ...writes,
  };
}

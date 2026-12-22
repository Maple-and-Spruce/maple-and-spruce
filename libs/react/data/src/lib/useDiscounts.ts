'use client';

import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  Discount,
  CreateDiscountInput,
  UpdateDiscountInput,
  DiscountStatus,
  DiscountProgram,
} from '@maple/ts/domain';
import type {
  GetDiscountsRequest,
  GetDiscountsResponse,
  CreateDiscountRequest,
  CreateDiscountResponse,
  UpdateDiscountRequest,
  UpdateDiscountResponse,
  DeleteDiscountRequest,
  DeleteDiscountResponse,
} from '@maple/ts/firebase/api-types';
import { cachedList } from './cached-list';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

/**
 * Filters for fetching discounts
 */
export interface UseDiscountsFilters {
  status?: DiscountStatus;
  /**
   * Which program's codes to manage. Each admin page pins this so the two
   * never mix. It is a filter, not a permission — the server forces a
   * non-admin caller to `music-together` regardless of what is sent.
   */
  program?: DiscountProgram;
}

const DISCOUNTS_KEY = ['discounts'];

/**
 * Discount codes matching the filters, and the calls that change them, served
 * by the `discounts` router (#62).
 */
export function useDiscounts(filters?: UseDiscountsFilters) {
  const status = filters?.status;
  const program = filters?.program;
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: [...DISCOUNTS_KEY, { status, program }],
    queryFn: async () =>
      (
        await callRoute<GetDiscountsRequest, GetDiscountsResponse>(
          'discounts', 'getDiscounts', { status, program }
        )
      ).discounts,
  });

  const writes = useMemo(() => {
    const list = cachedList<Discount>(
      queryClient,
      [...DISCOUNTS_KEY, { status, program }],
      DISCOUNTS_KEY
    );
    return {
      createDiscount: async (input: CreateDiscountInput): Promise<Discount> => {
        const { discount } = await callRoute<CreateDiscountRequest, CreateDiscountResponse>(
          'discounts', 'createDiscount', input
        );
        list.add(discount);
        return discount;
      },
      updateDiscount: async (input: UpdateDiscountInput): Promise<Discount> => {
        const { discount } = await callRoute<UpdateDiscountRequest, UpdateDiscountResponse>(
          'discounts', 'updateDiscount', input
        );
        list.replace(discount);
        return discount;
      },
      deleteDiscount: async (id: string): Promise<void> => {
        await callRoute<DeleteDiscountRequest, DeleteDiscountResponse>(
          'discounts', 'deleteDiscount', { id }
        );
        list.remove(id);
      },
    };
  }, [queryClient, status, program]);

  return {
    discountsState: useRequestState(query, 'Failed to fetch discounts'),
    ...writes,
  };
}

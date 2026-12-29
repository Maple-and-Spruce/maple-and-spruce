'use client';

import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ClassMonthPlan } from '@maple/ts/domain';
import { classesApi, createClient } from '@maple/ts/firebase/api-contract';
import type { SetClassMonthPlanRequest } from '@maple/ts/firebase/api-types';
import { callRoute } from './call-route';
import { useRequestState } from './use-request-state';

const api = createClient(classesApi, callRoute);
const PLANS_KEY = ['classMonthPlans'];

/** What was decided about each month's classes, shared by the studio (admin). */
export function useClassMonthPlans() {
  const queryClient = useQueryClient();
  const [saveError, setSaveError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: PLANS_KEY,
    queryFn: async () => (await api.getClassMonthPlans({})).plans,
  });

  /** Resolves to whether it was saved; a failure leaves the old answer and sets `saveError`. */
  const setPlan = useCallback(
    async (input: SetClassMonthPlanRequest): Promise<boolean> => {
      setSaveError(null);
      try {
        const { plan } = await api.setClassMonthPlan(input);
        queryClient.setQueryData<ClassMonthPlan[]>(PLANS_KEY, (plans) => [
          ...(plans ?? []).filter((p) => p.month !== plan.month),
          plan,
        ]);
        return true;
      } catch (error) {
        console.error('Failed to save a month plan:', error);
        setSaveError("Couldn't save that. Try again.");
        return false;
      }
    },
    [queryClient]
  );

  return {
    plansState: useRequestState(query, 'Failed to load the class plans'),
    setPlan,
    saveError,
  };
}

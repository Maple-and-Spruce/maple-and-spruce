/**
 * Month plans: what Home may ask about a month's classes, and when. Setting a
 * day or saying "this is enough" is shared, so it goes quiet for everyone.
 */
import type { FunctionContext } from '@maple/firebase/functions';
import { ClassMonthPlanRepository } from '@maple/firebase/database';
import { zonedDateKey } from '@maple/ts/domain';
import type {
  GetClassMonthPlansResponse,
  SetClassMonthPlanRequest,
  SetClassMonthPlanResponse,
} from '@maple/ts/firebase/api-types';

export async function getClassMonthPlans(): Promise<GetClassMonthPlansResponse> {
  const thisMonth = zonedDateKey(new Date()).slice(0, 7);
  return { plans: await ClassMonthPlanRepository.findFrom(thisMonth) };
}

export async function setClassMonthPlan(
  data: SetClassMonthPlanRequest,
  context: FunctionContext
): Promise<SetClassMonthPlanResponse> {
  const plan = await ClassMonthPlanRepository.set({
    month: data.month,
    quietUntil: data.quietUntil,
    settled: data.settled,
    updatedByUid: context?.uid,
  });
  return { plan };
}

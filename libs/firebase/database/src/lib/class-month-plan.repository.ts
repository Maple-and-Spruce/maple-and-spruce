/**
 * Class Month Plan Repository
 *
 * What was decided about each month's classes: "ask me again on this day" or
 * "this is enough". Shared, so Home goes quiet for everyone at the studio. One
 * document per month, at the month itself (`2027-02`).
 */
import { db, toDate } from './utilities/database.config';
import type { ClassMonthPlan } from '@maple/ts/domain';

const COLLECTION = 'classMonthPlans';

function docToClassMonthPlan(
  doc: FirebaseFirestore.DocumentSnapshot
): ClassMonthPlan | undefined {
  const data = doc.exists ? doc.data() : undefined;
  if (!data) return undefined;
  return {
    month: data.month,
    quietUntil: data.quietUntil ?? undefined,
    settled: data.settled ?? undefined,
    updatedAt: toDate(data.updatedAt),
    updatedByUid: data.updatedByUid ?? undefined,
  };
}

export const ClassMonthPlanRepository = {
  /** Plans for this month (`YYYY-MM`) and later. */
  async findFrom(month: string): Promise<ClassMonthPlan[]> {
    const snapshot = await db.collection(COLLECTION).where('month', '>=', month).get();
    return snapshot.docs
      .map(docToClassMonthPlan)
      .filter((p): p is ClassMonthPlan => p !== undefined);
  },

  /** Replace the month's plan: the latest answer is the only one that counts. */
  async set(input: Omit<ClassMonthPlan, 'updatedAt'>): Promise<ClassMonthPlan> {
    const plan: ClassMonthPlan = { ...input, updatedAt: new Date() };
    await db
      .collection(COLLECTION)
      .doc(plan.month)
      .set({
        month: plan.month,
        quietUntil: plan.quietUntil ?? null,
        settled: plan.settled ?? null,
        updatedAt: plan.updatedAt,
        updatedByUid: plan.updatedByUid ?? null,
      });
    return plan;
  },
};

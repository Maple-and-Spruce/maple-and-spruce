'use client';

import { useCallback, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useClassMonthPlans } from '@maple/react/data';
import { planDeadline } from '@maple/ts/domain';
import { useRoles } from '@maple/react/auth';
import { PlanMonth, planMonthParam } from '../../../../components/class-planning';
import { useClasses, useInstructors, useRegistrations } from '../../../../hooks';

function PlanMonthContent() {
  const [now] = useState(() => new Date());
  const month = planMonthParam(useSearchParams().get('month'), now);
  const { classesState, duplicateClass, updateClass, deleteClass } = useClasses();
  const { registrationsState } = useRegistrations();
  const { instructorsState } = useInstructors();
  const { setPlan } = useClassMonthPlans();

  const createDraft = useCallback(
    async (sourceClassId: string, name: string, date: Date) => {
      // The copy keeps the photos, price and wording; it has no date or name of its own yet.
      const copy = await duplicateClass(sourceClassId);
      try {
        await updateClass({ id: copy.id, name, sessions: [{ dateTime: date }] });
      } catch (error) {
        // Without its date the copy is clutter, and trying again would make another.
        await deleteClass(copy.id).catch(() => undefined);
        throw error;
      }
    },
    [duplicateClass, updateClass, deleteClass]
  );

  return (
    <PlanMonth
      key={month}
      month={month}
      classesState={classesState}
      registrationsState={registrationsState}
      instructorsState={instructorsState}
      now={now}
      onCreateDraft={createDraft}
      onPlanned={() => setPlan({ month, quietUntil: planDeadline(month) })}
    />
  );
}

/** Plan one month's classes: `/classes/plan?month=2027-02`. Admin only: it makes classes. */
export default function PlanMonthPage() {
  const { isAdmin } = useRoles();
  return isAdmin ? <PlanMonthContent /> : null;
}

'use client';

import { StaffHoursView } from '../../../components/staff-hours';
import { useWorkShifts } from '../../../hooks';

/** Staff hours waiting for approval, and the ones already in Square. */
export default function StaffHoursPage() {
  const { workShiftsState, approveShift, saveShift, deleteShift } = useWorkShifts();
  return (
    <StaffHoursView
      workShiftsState={workShiftsState}
      onApprove={approveShift}
      onSave={saveShift}
      onDelete={deleteShift}
    />
  );
}

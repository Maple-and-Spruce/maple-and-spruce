'use client';

import { useEffect } from 'react';
import { MyHoursView } from '../../components/staff-hours';
import { useMyWorkShifts } from '../../hooks';
import { warmCallables } from '../../lib/warmup';

/**
 * `/hours`: staff type in their shifts. Public, no sign-in; the PIN is checked
 * by the `workShifts` router on every call. An admin approves the shifts on
 * `/staff-hours`.
 */
export default function HoursPage() {
  const { shiftsState, unlock, lock, saveShift, deleteShift } = useMyWorkShifts();
  // Boots the function while the PIN is being typed.
  useEffect(() => warmCallables([{ router: 'workShifts', route: 'getMyWorkShifts' }]), []);
  return (
    <MyHoursView
      shiftsState={shiftsState}
      onUnlock={unlock}
      onLock={lock}
      onSave={saveShift}
      onDelete={deleteShift}
    />
  );
}

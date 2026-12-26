'use client';

import { useCallback, useRef, useState } from 'react';
import { errorMessageFor, type RequestState, type StaffWorkShift, type WorkShiftInput } from '@maple/ts/domain';
import { createClient, workShiftsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';

const api = createClient(workShiftsApi, callRoute);

/**
 * The public `/hours` page. The PIN is held in memory only, sent with every
 * call, and gone on `lock` or a reload; nothing is cached or stored, because
 * the page is used on a shared laptop.
 */
export function useMyWorkShifts() {
  const pin = useRef('');
  const [shiftsState, setShiftsState] = useState<RequestState<StaffWorkShift[]>>({
    status: 'idle',
  });

  const change = (edit: (shifts: StaffWorkShift[]) => StaffWorkShift[]) =>
    setShiftsState((state) =>
      state.status === 'success' ? { status: 'success', data: edit(state.data) } : state
    );

  const unlock = useCallback(async (entered: string): Promise<void> => {
    setShiftsState({ status: 'loading' });
    try {
      const { shifts } = await api.getMyWorkShifts({ pin: entered });
      pin.current = entered;
      setShiftsState({ status: 'success', data: shifts });
    } catch (error) {
      setShiftsState({
        status: 'error',
        error: errorMessageFor(error, 'Could not open your hours. Try again.'),
      });
    }
  }, []);

  const lock = useCallback(() => {
    pin.current = '';
    setShiftsState({ status: 'idle' });
  }, []);

  /**
   * Runs a write. A refusal often means the list is out of date, such as a
   * shift approved since it loaded, so reload it, then pass the refusal on.
   */
  const write = useCallback(async <T>(call: Promise<T>): Promise<T> => {
    try {
      return await call;
    } catch (error) {
      try {
        const { shifts } = await api.getMyWorkShifts({ pin: pin.current });
        change(() => shifts);
      } catch {
        // The refusal below is what matters.
      }
      throw error;
    }
  }, []);

  /** Adds a shift, or changes the one with `id`. Throws on a refusal. */
  const saveShift = useCallback(
    async (shift: WorkShiftInput, id?: string): Promise<void> => {
      const { shift: saved } = await write(
        api.saveMyWorkShift({ pin: pin.current, shift, ...(id ? { id } : {}) })
      );
      change((shifts) => [...shifts.filter((s) => s.id !== saved.id), saved]);
    },
    [write]
  );

  const deleteShift = useCallback(
    async (id: string): Promise<void> => {
      await write(api.deleteMyWorkShift({ pin: pin.current, id }));
      change((shifts) => shifts.filter((s) => s.id !== id));
    },
    [write]
  );

  return { shiftsState, unlock, lock, saveShift, deleteShift };
}

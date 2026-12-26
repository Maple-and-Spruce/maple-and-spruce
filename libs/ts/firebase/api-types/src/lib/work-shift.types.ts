/**
 * The `workShifts` router: hours typed in on `/hours` with a PIN, approved by
 * an admin, then sent to Square as timecards.
 */
import type {
  StaffWorkShift,
  WorkShift,
  WorkShiftInput,
  WorkShiftPaySettings,
} from '@maple/ts/domain';

/** Public routes: the PIN goes with every call. */
export interface GetMyWorkShiftsRequest {
  pin: string;
}
export interface GetMyWorkShiftsResponse {
  shifts: StaffWorkShift[];
}

export interface SaveMyWorkShiftRequest {
  pin: string;
  /** Left out for a new shift. */
  id?: string;
  shift: WorkShiftInput;
}
export interface SaveMyWorkShiftResponse {
  shift: StaffWorkShift;
}

export interface DeleteMyWorkShiftRequest {
  pin: string;
  id: string;
}
export interface DeleteMyWorkShiftResponse {
  success: boolean;
}

/** Admin routes. */
export type GetWorkShiftsRequest = Record<string, never>;
export interface GetWorkShiftsResponse {
  shifts: WorkShift[];
  /** What each kind of work pays now; missing until settings are saved. */
  rateCents?: WorkShiftPaySettings['rateCents'];
}

export interface SaveWorkShiftRequest {
  id?: string;
  shift: WorkShiftInput;
}
export interface SaveWorkShiftResponse {
  shift: WorkShift;
}

export interface DeleteWorkShiftRequest {
  id: string;
}
export interface DeleteWorkShiftResponse {
  success: boolean;
}

export interface ApproveWorkShiftRequest {
  id: string;
  /** The version the admin was looking at; a newer one is refused. */
  updatedAt: Date;
}
export interface ApproveWorkShiftResponse {
  shift: WorkShift;
}

export type GetWorkShiftSettingsRequest = Record<string, never>;
export interface GetWorkShiftSettingsResponse {
  hasPin: boolean;
  settings?: WorkShiftPaySettings;
  /** Active Square team members to pick from. */
  teamMembers: Array<{ id: string; name: string }>;
}

export interface SaveWorkShiftSettingsRequest extends WorkShiftPaySettings {
  /** Left out to keep the current PIN. */
  pin?: string;
}
export interface SaveWorkShiftSettingsResponse {
  hasPin: boolean;
  settings: WorkShiftPaySettings;
}

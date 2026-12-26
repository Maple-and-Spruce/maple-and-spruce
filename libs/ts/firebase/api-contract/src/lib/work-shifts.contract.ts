import type {
  ApproveWorkShiftRequest,
  ApproveWorkShiftResponse,
  DeleteMyWorkShiftRequest,
  DeleteMyWorkShiftResponse,
  DeleteWorkShiftRequest,
  DeleteWorkShiftResponse,
  GetMyWorkShiftsRequest,
  GetMyWorkShiftsResponse,
  GetWorkShiftSettingsRequest,
  GetWorkShiftSettingsResponse,
  GetWorkShiftsRequest,
  GetWorkShiftsResponse,
  SaveMyWorkShiftRequest,
  SaveMyWorkShiftResponse,
  SaveWorkShiftRequest,
  SaveWorkShiftResponse,
  SaveWorkShiftSettingsRequest,
  SaveWorkShiftSettingsResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Staff hours. The three `My` routes are public and need the PIN. */
export const workShiftsApi = defineApi('workShifts', {
  getMyWorkShifts: route<GetMyWorkShiftsRequest, GetMyWorkShiftsResponse>(),
  saveMyWorkShift: route<SaveMyWorkShiftRequest, SaveMyWorkShiftResponse>(),
  deleteMyWorkShift: route<DeleteMyWorkShiftRequest, DeleteMyWorkShiftResponse>(),
  getWorkShifts: route<GetWorkShiftsRequest, GetWorkShiftsResponse>(),
  saveWorkShift: route<SaveWorkShiftRequest, SaveWorkShiftResponse>(),
  deleteWorkShift: route<DeleteWorkShiftRequest, DeleteWorkShiftResponse>(),
  approveWorkShift: route<ApproveWorkShiftRequest, ApproveWorkShiftResponse>(),
  getWorkShiftSettings: route<GetWorkShiftSettingsRequest, GetWorkShiftSettingsResponse>(),
  saveWorkShiftSettings: route<SaveWorkShiftSettingsRequest, SaveWorkShiftSettingsResponse>(),
});

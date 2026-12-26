import type {
  DetectSyncConflictsRequest,
  DetectSyncConflictsResponse,
  GetSyncConflictSummaryRequest,
  GetSyncConflictSummaryResponse,
  GetSyncConflictsRequest,
  GetSyncConflictsResponse,
  ResolveSyncConflictRequest,
  ResolveSyncConflictResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Where our products disagree with Square or Etsy, and settling it. */
export const syncConflictsApi = defineApi('syncConflicts', {
  getSyncConflicts: route<GetSyncConflictsRequest, GetSyncConflictsResponse>(),
  getSyncConflictSummary: route<
    GetSyncConflictSummaryRequest,
    GetSyncConflictSummaryResponse
  >(),
  detectSyncConflicts: route<DetectSyncConflictsRequest, DetectSyncConflictsResponse>(),
  resolveSyncConflict: route<ResolveSyncConflictRequest, ResolveSyncConflictResponse>(),
});

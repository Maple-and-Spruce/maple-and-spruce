import type {
  CreateMusicTogetherDemoRequest,
  CreateMusicTogetherDemoResponse,
  CreateMusicTogetherSectionRequest,
  CreateMusicTogetherSectionResponse,
  CreateMusicTogetherSemesterRequest,
  CreateMusicTogetherSemesterResponse,
  DeleteMusicTogetherDemoRequest,
  DeleteMusicTogetherDemoResponse,
  DuplicateMusicTogetherSectionRequest,
  DuplicateMusicTogetherSectionResponse,
  GetMusicTogetherDemoRsvpsRequest,
  GetMusicTogetherDemoRsvpsResponse,
  GetMusicTogetherDemosRequest,
  GetMusicTogetherDemosResponse,
  GetMusicTogetherInterestRequest,
  GetMusicTogetherInterestResponse,
  GetMusicTogetherRosterRequest,
  GetMusicTogetherRosterResponse,
  GetMusicTogetherSectionsRequest,
  GetMusicTogetherSectionsResponse,
  GetMusicTogetherSemestersRequest,
  GetMusicTogetherSemestersResponse,
  UpdateMusicTogetherDemoRequest,
  UpdateMusicTogetherDemoResponse,
  UpdateMusicTogetherSectionRequest,
  UpdateMusicTogetherSectionResponse,
  UpdateMusicTogetherSemesterRequest,
  UpdateMusicTogetherSemesterResponse,
  WaiveMusicTogetherInstallmentRequest,
  WaiveMusicTogetherInstallmentResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Music Together, for staff. The website's reads are on `publicSite`. */
export const musicTogetherApi = defineApi('musicTogether', {
  getMusicTogetherSemesters: route<
    GetMusicTogetherSemestersRequest,
    GetMusicTogetherSemestersResponse
  >(),
  createMusicTogetherSemester: route<
    CreateMusicTogetherSemesterRequest,
    CreateMusicTogetherSemesterResponse
  >(),
  updateMusicTogetherSemester: route<
    UpdateMusicTogetherSemesterRequest,
    UpdateMusicTogetherSemesterResponse
  >(),
  getMusicTogetherSections: route<
    GetMusicTogetherSectionsRequest,
    GetMusicTogetherSectionsResponse
  >(),
  createMusicTogetherSection: route<
    CreateMusicTogetherSectionRequest,
    CreateMusicTogetherSectionResponse
  >(),
  updateMusicTogetherSection: route<
    UpdateMusicTogetherSectionRequest,
    UpdateMusicTogetherSectionResponse
  >(),
  duplicateMusicTogetherSection: route<
    DuplicateMusicTogetherSectionRequest,
    DuplicateMusicTogetherSectionResponse
  >(),
  getMusicTogetherDemos: route<
    GetMusicTogetherDemosRequest,
    GetMusicTogetherDemosResponse
  >(),
  createMusicTogetherDemo: route<
    CreateMusicTogetherDemoRequest,
    CreateMusicTogetherDemoResponse
  >(),
  updateMusicTogetherDemo: route<
    UpdateMusicTogetherDemoRequest,
    UpdateMusicTogetherDemoResponse
  >(),
  deleteMusicTogetherDemo: route<
    DeleteMusicTogetherDemoRequest,
    DeleteMusicTogetherDemoResponse
  >(),
  getMusicTogetherDemoRsvps: route<
    GetMusicTogetherDemoRsvpsRequest,
    GetMusicTogetherDemoRsvpsResponse
  >(),
  getMusicTogetherInterest: route<
    GetMusicTogetherInterestRequest,
    GetMusicTogetherInterestResponse
  >(),
  getMusicTogetherRoster: route<
    GetMusicTogetherRosterRequest,
    GetMusicTogetherRosterResponse
  >(),
  waiveMusicTogetherInstallment: route<
    WaiveMusicTogetherInstallmentRequest,
    WaiveMusicTogetherInstallmentResponse
  >(),
});

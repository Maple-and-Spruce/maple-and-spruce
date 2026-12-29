import type {
  CreateLessonBlockRequest,
  CreateLessonBlockResponse,
  CreateLessonRequest,
  CreateLessonResponse,
  CreateLessonSeriesRequest,
  CreateLessonSeriesResponse,
  CreateStudentLessonScheduleRequest,
  CreateStudentLessonScheduleResponse,
  DeleteLessonBlockRequest,
  DeleteLessonBlockResponse,
  DeleteLessonRequest,
  DeleteLessonResponse,
  DismissInboxItemRequest,
  DismissInboxItemResponse,
  GetInboxRequest,
  GetInboxResponse,
  GetLessonBillingRequest,
  GetLessonBillingResponse,
  GetLessonBlocksRequest,
  GetLessonBlocksResponse,
  GetLessonInquiriesRequest,
  GetLessonInquiriesResponse,
  GetLessonsRequest,
  GetLessonsResponse,
  GetMyDayLessonsRequest,
  GetMyDayLessonsResponse,
  GetMyWeekRequest,
  GetMyWeekResponse,
  GetPosLessonAttributionSummaryRequest,
  GetPosLessonAttributionSummaryResponse,
  GetPosLessonAttributionsRequest,
  GetPosLessonAttributionsResponse,
  GetStudentLessonSchedulesRequest,
  GetStudentLessonSchedulesResponse,
  GetStudioDayRequest,
  GetStudioDayResponse,
  PushLessonsBackRequest,
  PushLessonsBackResponse,
  RescheduleLessonWithCreditRequest,
  RescheduleLessonWithCreditResponse,
  ResolvePosLessonAttributionRequest,
  ResolvePosLessonAttributionResponse,
  SaveLessonBillingRuleRequest,
  SaveLessonBillingRuleResponse,
  UpdateLessonBlockRequest,
  UpdateLessonBlockResponse,
  UpdateLessonInquiryStatusRequest,
  UpdateLessonInquiryStatusResponse,
  UpdateLessonRequest,
  UpdateLessonResponse,
  UpdateLessonScheduledChargeRequest,
  UpdateLessonScheduledChargeResponse,
  UpdateStudentLessonScheduleRequest,
  UpdateStudentLessonScheduleResponse,
  RestoreInboxItemRequest,
  RestoreInboxItemResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Lessons, blocks, weekly times, the Inbox, inquiries and billing rules. Charging is on `lessonPayments`. */
export const lessonsApi = defineApi('lessons', {
  getLessons: route<GetLessonsRequest, GetLessonsResponse>(),
  createLesson: route<CreateLessonRequest, CreateLessonResponse>(),
  createLessonSeries: route<CreateLessonSeriesRequest, CreateLessonSeriesResponse>(),
  updateLesson: route<UpdateLessonRequest, UpdateLessonResponse>(),
  deleteLesson: route<DeleteLessonRequest, DeleteLessonResponse>(),
  rescheduleLessonWithCredit: route<
    RescheduleLessonWithCreditRequest,
    RescheduleLessonWithCreditResponse
  >(),
  pushLessonsBack: route<PushLessonsBackRequest, PushLessonsBackResponse>(),
  getLessonBlocks: route<GetLessonBlocksRequest, GetLessonBlocksResponse>(),
  createLessonBlock: route<CreateLessonBlockRequest, CreateLessonBlockResponse>(),
  updateLessonBlock: route<UpdateLessonBlockRequest, UpdateLessonBlockResponse>(),
  deleteLessonBlock: route<DeleteLessonBlockRequest, DeleteLessonBlockResponse>(),
  getStudentLessonSchedules: route<
    GetStudentLessonSchedulesRequest,
    GetStudentLessonSchedulesResponse
  >(),
  createStudentLessonSchedule: route<
    CreateStudentLessonScheduleRequest,
    CreateStudentLessonScheduleResponse
  >(),
  updateStudentLessonSchedule: route<
    UpdateStudentLessonScheduleRequest,
    UpdateStudentLessonScheduleResponse
  >(),
  getMyDayLessons: route<GetMyDayLessonsRequest, GetMyDayLessonsResponse>(),
  getMyWeek: route<GetMyWeekRequest, GetMyWeekResponse>(),
  getStudioDay: route<GetStudioDayRequest, GetStudioDayResponse>(),
  getInbox: route<GetInboxRequest, GetInboxResponse>(),
  dismissInboxItem: route<DismissInboxItemRequest, DismissInboxItemResponse>(),
  restoreInboxItem: route<RestoreInboxItemRequest, RestoreInboxItemResponse>(),
  getLessonInquiries: route<GetLessonInquiriesRequest, GetLessonInquiriesResponse>(),
  updateLessonInquiryStatus: route<
    UpdateLessonInquiryStatusRequest,
    UpdateLessonInquiryStatusResponse
  >(),
  getLessonBilling: route<GetLessonBillingRequest, GetLessonBillingResponse>(),
  saveLessonBillingRule: route<
    SaveLessonBillingRuleRequest,
    SaveLessonBillingRuleResponse
  >(),
  updateLessonScheduledCharge: route<
    UpdateLessonScheduledChargeRequest,
    UpdateLessonScheduledChargeResponse
  >(),
  getPosLessonAttributions: route<
    GetPosLessonAttributionsRequest,
    GetPosLessonAttributionsResponse
  >(),
  getPosLessonAttributionSummary: route<
    GetPosLessonAttributionSummaryRequest,
    GetPosLessonAttributionSummaryResponse
  >(),
  resolvePosLessonAttribution: route<
    ResolvePosLessonAttributionRequest,
    ResolvePosLessonAttributionResponse
  >(),
});

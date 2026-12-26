import type {
  ChargeLessonsNowRequest,
  ChargeLessonsNowResponse,
  GetSquareCardCandidatesRequest,
  GetSquareCardCandidatesResponse,
  RunLessonBillingRequest,
  RunLessonBillingResult,
  UpdateStudentSquareCardRequest,
  UpdateStudentSquareCardResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Taking money for lessons, and the cards it is taken from. */
export const lessonPaymentsApi = defineApi('lessonPayments', {
  chargeLessonsNow: route<ChargeLessonsNowRequest, ChargeLessonsNowResponse>(),
  triggerLessonBilling: route<RunLessonBillingRequest, RunLessonBillingResult>(),
  getSquareCardCandidates: route<
    GetSquareCardCandidatesRequest,
    GetSquareCardCandidatesResponse
  >(),
  updateStudentSquareCard: route<
    UpdateStudentSquareCardRequest,
    UpdateStudentSquareCardResponse
  >(),
});

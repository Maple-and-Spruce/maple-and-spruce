import type {
  GenerateClassInstructorStatementRequest,
  GenerateClassInstructorStatementResponse,
  GeneratePayoutRequest,
  GeneratePayoutResponse,
  GetClassInstructorStatementRequest,
  GetClassInstructorStatementResponse,
  GetClassInstructorStatementsRequest,
  GetClassInstructorStatementsResponse,
  GetPayoutsRequest,
  GetPayoutsResponse,
  GetTeacherPayoutsRequest,
  GetTeacherPayoutsResponse,
  MarkClassInstructorStatementPaidRequest,
  MarkClassInstructorStatementPaidResponse,
  MarkPayoutPaidRequest,
  MarkPayoutPaidResponse,
  PreviewClassInstructorPayoutsRequest,
  PreviewClassInstructorPayoutsResponse,
  RecordClassInstructorPaymentRequest,
  RecordClassInstructorPaymentResponse,
  VoidClassInstructorStatementRequest,
  VoidClassInstructorStatementResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** What artists, lesson teachers and class instructors are owed and have been paid. */
export const payoutsApi = defineApi('payouts', {
  previewClassInstructorPayouts: route<
    PreviewClassInstructorPayoutsRequest,
    PreviewClassInstructorPayoutsResponse
  >(),
  generateClassInstructorStatement: route<
    GenerateClassInstructorStatementRequest,
    GenerateClassInstructorStatementResponse
  >(),
  getClassInstructorStatements: route<
    GetClassInstructorStatementsRequest,
    GetClassInstructorStatementsResponse
  >(),
  getClassInstructorStatement: route<
    GetClassInstructorStatementRequest,
    GetClassInstructorStatementResponse
  >(),
  markClassInstructorStatementPaid: route<
    MarkClassInstructorStatementPaidRequest,
    MarkClassInstructorStatementPaidResponse
  >(),
  recordClassInstructorPayment: route<
    RecordClassInstructorPaymentRequest,
    RecordClassInstructorPaymentResponse
  >(),
  voidClassInstructorStatement: route<
    VoidClassInstructorStatementRequest,
    VoidClassInstructorStatementResponse
  >(),
  getArtistPayouts: route<GetPayoutsRequest, GetPayoutsResponse>(),
  generateArtistPayout: route<GeneratePayoutRequest, GeneratePayoutResponse>(),
  markArtistPayoutPaid: route<MarkPayoutPaidRequest, MarkPayoutPaidResponse>(),
  getTeacherPayouts: route<GetTeacherPayoutsRequest, GetTeacherPayoutsResponse>(),
});

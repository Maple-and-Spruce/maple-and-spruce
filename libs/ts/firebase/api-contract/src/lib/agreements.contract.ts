import type {
  CreateAgreementTemplateRequest,
  CreateAgreementTemplateResponse,
  DeleteAgreementTemplateRequest,
  DeleteAgreementTemplateResponse,
  GetAgreementRequestsRequest,
  GetAgreementRequestsResponse,
  GetAgreementTemplateRequest,
  GetAgreementTemplateResponse,
  GetAgreementTemplatesRequest,
  GetAgreementTemplatesResponse,
  GetSignedAgreementRequest,
  GetSignedAgreementResponse,
  GetSignedAgreementsRequest,
  GetSignedAgreementsResponse,
  ResendAgreementRequestRequest,
  ResendAgreementRequestResponse,
  SendAgreementRequestRequest,
  SendAgreementRequestResponse,
  UpdateAgreementTemplateRequest,
  UpdateAgreementTemplateResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Agreement templates, requests to sign, and signed agreements, for staff. */
export const agreementsApi = defineApi('agreements', {
  getAgreementTemplates: route<
    GetAgreementTemplatesRequest,
    GetAgreementTemplatesResponse
  >(),
  getAgreementTemplate: route<
    GetAgreementTemplateRequest,
    GetAgreementTemplateResponse
  >(),
  createAgreementTemplate: route<
    CreateAgreementTemplateRequest,
    CreateAgreementTemplateResponse
  >(),
  updateAgreementTemplate: route<
    UpdateAgreementTemplateRequest,
    UpdateAgreementTemplateResponse
  >(),
  deleteAgreementTemplate: route<
    DeleteAgreementTemplateRequest,
    DeleteAgreementTemplateResponse
  >(),
  getAgreementRequests: route<
    GetAgreementRequestsRequest,
    GetAgreementRequestsResponse
  >(),
  sendAgreementRequest: route<
    SendAgreementRequestRequest,
    SendAgreementRequestResponse
  >(),
  resendAgreementRequest: route<
    ResendAgreementRequestRequest,
    ResendAgreementRequestResponse
  >(),
  getSignedAgreements: route<GetSignedAgreementsRequest, GetSignedAgreementsResponse>(),
  getSignedAgreement: route<GetSignedAgreementRequest, GetSignedAgreementResponse>(),
});

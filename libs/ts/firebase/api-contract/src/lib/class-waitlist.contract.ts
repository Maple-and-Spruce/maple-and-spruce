import type {
  GetWaitlistFollowUpsRequest,
  GetWaitlistFollowUpsResponse,
  OptOutOfWaitlistEmailsRequest,
  OptOutOfWaitlistEmailsResponse,
  SendWaitlistFollowUpRequest,
  SendWaitlistFollowUpResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Following up with class waitlisters. The opt-out is public. */
export const classWaitlistApi = defineApi('classWaitlist', {
  getWaitlistFollowUps: route<
    GetWaitlistFollowUpsRequest,
    GetWaitlistFollowUpsResponse
  >(),
  sendWaitlistFollowUp: route<
    SendWaitlistFollowUpRequest,
    SendWaitlistFollowUpResponse
  >(),
  optOutOfWaitlistEmails: route<
    OptOutOfWaitlistEmailsRequest,
    OptOutOfWaitlistEmailsResponse
  >(),
});

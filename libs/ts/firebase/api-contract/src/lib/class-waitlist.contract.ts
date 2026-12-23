import type {
  GetClassWaitlistCountsRequest,
  GetClassWaitlistCountsResponse,
  GetClassWaitlistRequest,
  GetClassWaitlistResponse,
  GetWaitlistFollowUpsRequest,
  GetWaitlistFollowUpsResponse,
  OptOutOfWaitlistEmailsRequest,
  OptOutOfWaitlistEmailsResponse,
  SendWaitlistFollowUpRequest,
  SendWaitlistFollowUpResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Class waitlists, and following up with the people on them. The opt-out is public. */
export const classWaitlistApi = defineApi('classWaitlist', {
  getClassWaitlist: route<GetClassWaitlistRequest, GetClassWaitlistResponse>(),
  getClassWaitlistCounts: route<
    GetClassWaitlistCountsRequest,
    GetClassWaitlistCountsResponse
  >(),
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

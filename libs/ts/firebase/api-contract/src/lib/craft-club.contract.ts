import type {
  ApproveCraftClubMemberRequest,
  ApproveCraftClubMemberResponse,
  CheckCraftClubEligibilityRequest,
  CheckCraftClubEligibilityResponse,
  GetCraftClubMembersRequest,
  GetCraftClubMembersResponse,
  GetCraftClubSubscriptionRequest,
  GetCraftClubSubscriptionResponse,
  RequestCraftClubAccessRequest,
  RequestCraftClubAccessResponse,
  RequestCraftClubManageLinkRequest,
  RequestCraftClubManageLinkResponse,
  StartCraftClubSessionRequest,
  StartCraftClubSessionResponse,
  UpdateCraftClubMemberRequest,
  UpdateCraftClubMemberResponse,
} from '@maple/ts/firebase/api-types';
import { defineApi, route } from './contract';

/** Craft Club members and approvals. The website also calls five of these, without the contract. */
export const craftClubApi = defineApi('craftClub', {
  getCraftClubMembers: route<GetCraftClubMembersRequest, GetCraftClubMembersResponse>(),
  approveCraftClubMember: route<
    ApproveCraftClubMemberRequest,
    ApproveCraftClubMemberResponse
  >(),
  updateCraftClubMember: route<
    UpdateCraftClubMemberRequest,
    UpdateCraftClubMemberResponse
  >(),
  checkCraftClubEligibility: route<
    CheckCraftClubEligibilityRequest,
    CheckCraftClubEligibilityResponse
  >(),
  requestCraftClubAccess: route<
    RequestCraftClubAccessRequest,
    RequestCraftClubAccessResponse
  >(),
  requestCraftClubManageLink: route<
    RequestCraftClubManageLinkRequest,
    RequestCraftClubManageLinkResponse
  >(),
  startCraftClubSession: route<
    StartCraftClubSessionRequest,
    StartCraftClubSessionResponse
  >(),
  getCraftClubSubscription: route<
    GetCraftClubSubscriptionRequest,
    GetCraftClubSubscriptionResponse
  >(),
});

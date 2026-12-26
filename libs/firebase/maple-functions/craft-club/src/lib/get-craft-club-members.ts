/**
 * Get Craft Club Members
 *
 * Admin-only listing of Craft Club members, optionally filtered by status.
 * Deployed to us-east4 via CI/CD pipeline.
 */
import { CraftClubMemberRepository } from '@maple/firebase/database';
import type {
  GetCraftClubMembersRequest,
  GetCraftClubMembersResponse,
} from '@maple/ts/firebase/api-types';

export async function getCraftClubMembers(
  data: GetCraftClubMembersRequest
): Promise<GetCraftClubMembersResponse> {
  const members = await CraftClubMemberRepository.findAll({
    status: data.status,
  });

  return { members };
}

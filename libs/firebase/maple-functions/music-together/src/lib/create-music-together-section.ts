/**
 * Create Music Together Section (admin)
 *
 * Creates a new Music Together section (one term of the program). Validates
 * with the shared Vest suite. Deployed to us-east4 via CI/CD (maple-core).
 */
import { MusicTogetherSectionRepository } from '@maple/firebase/database';
import type {
  CreateMusicTogetherSectionRequest,
  CreateMusicTogetherSectionResponse,
} from '@maple/ts/firebase/api-types';

export async function createMusicTogetherSection(
  data: CreateMusicTogetherSectionRequest
): Promise<CreateMusicTogetherSectionResponse> {
  const section = await MusicTogetherSectionRepository.create(data);
  return { section };
}

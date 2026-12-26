/**
 * Create Music Together Section (admin)
 *
 * Creates a new Music Together section (one term of the program). Validates
 * with the shared Vest suite. Deployed to us-east4 via CI/CD (maple-core).
 */
import { assertRoomCanBeBooked } from '@maple/firebase/functions';
import { MusicTogetherSectionRepository } from '@maple/firebase/database';
import type {
  CreateMusicTogetherSectionRequest,
  CreateMusicTogetherSectionResponse,
} from '@maple/ts/firebase/api-types';

export async function createMusicTogetherSection(
  data: CreateMusicTogetherSectionRequest
): Promise<CreateMusicTogetherSectionResponse> {
  await assertRoomCanBeBooked(data.room);
  const section = await MusicTogetherSectionRepository.create(data);
  return { section };
}

/**
 * Create Music Together Semester (admin)
 *
 * Creates a new Music Together semester (one term of the program year).
 * Validates with the shared Vest suite. Deployed to us-east4 via CI/CD
 * (maple-core).
 */
import { MusicTogetherSemesterRepository } from '@maple/firebase/database';
import type {
  CreateMusicTogetherSemesterRequest,
  CreateMusicTogetherSemesterResponse,
} from '@maple/ts/firebase/api-types';

export async function createMusicTogetherSemester(
  data: CreateMusicTogetherSemesterRequest
): Promise<CreateMusicTogetherSemesterResponse> {
  const semester = await MusicTogetherSemesterRepository.create(data);
  return { semester };
}

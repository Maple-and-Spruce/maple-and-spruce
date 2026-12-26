/**
 * Create Music Together Demo (admin)
 *
 * Creates a new Music Together demo class (free, dated, capacity-gated
 * try-a-class at a free-text location). Validates with the shared Vest suite.
 * Gated to Admin + MtTeacher. Deployed to us-east4 via CI/CD (maple-core).
 */
import { MusicTogetherDemoRepository } from '@maple/firebase/database';
import type {
  CreateMusicTogetherDemoRequest,
  CreateMusicTogetherDemoResponse,
} from '@maple/ts/firebase/api-types';

export async function createMusicTogetherDemo(
  data: CreateMusicTogetherDemoRequest
): Promise<CreateMusicTogetherDemoResponse> {
  const demo = await MusicTogetherDemoRepository.create(data);
  return { demo };
}

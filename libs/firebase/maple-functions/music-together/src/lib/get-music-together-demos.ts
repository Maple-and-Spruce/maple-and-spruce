/**
 * Get Music Together Demos (admin)
 *
 * Lists Music Together demo classes for the admin app (authenticated). Also
 * returns per-demo RSVP counts (confirmed vs waitlisted) so the admin table can
 * show how full each demo is without opening the RSVP viewer. Gated to Admin +
 * MtTeacher. Deployed to us-east4 via CI/CD (maple-core codebase).
 */
import {
  MusicTogetherDemoRepository,
  MusicTogetherDemoRsvpRepository,
} from '@maple/firebase/database';
import type {
  GetMusicTogetherDemosResponse,
  MusicTogetherDemoCounts,
} from '@maple/ts/firebase/api-types';

export async function getMusicTogetherDemos(): Promise<GetMusicTogetherDemosResponse> {
  const demos = await MusicTogetherDemoRepository.findAll();

  const counts: Record<string, MusicTogetherDemoCounts> = {};
  await Promise.all(
    demos.map(async (demo) => {
      const [confirmed, waitlisted] = await Promise.all([
        MusicTogetherDemoRsvpRepository.countByDemoIdAndStatus(
          demo.id,
          'confirmed'
        ),
        MusicTogetherDemoRsvpRepository.countByDemoIdAndStatus(
          demo.id,
          'waitlisted'
        ),
      ]);
      if (confirmed > 0 || waitlisted > 0) {
        counts[demo.id] = { confirmed, waitlisted };
      }
    })
  );

  return { demos, counts };
}

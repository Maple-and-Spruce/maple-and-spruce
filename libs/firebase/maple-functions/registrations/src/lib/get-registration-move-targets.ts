/**
 * Get Registration Move Targets
 *
 * The classes a registration could move to: published, not started yet, booked
 * by the seat, with room for every spot on it. `moveRegistration` checks all of
 * this again in its transaction.
 */
import {
  throwFailedPrecondition,
  throwInvalidArgument,
  throwNotFound,
} from '@maple/firebase/functions';
import {
  ClassRepository,
  RegistrationRepository,
} from '@maple/firebase/database';
import {
  getSortedSessions,
  moveSeatsProblem,
  moveSourceProblem,
  moveTargetProblem,
  openSeats,
} from '@maple/ts/domain';
import type {
  GetRegistrationMoveTargetsRequest,
  GetRegistrationMoveTargetsResponse,
} from '@maple/ts/firebase/api-types';

export async function getRegistrationMoveTargets(
  data: GetRegistrationMoveTargetsRequest
): Promise<GetRegistrationMoveTargetsResponse> {
  if (!data.id) throwInvalidArgument('Registration ID is required');
  const registration = await RegistrationRepository.findById(data.id);
  if (!registration) throwNotFound('Registration', data.id);
  const problem = moveSourceProblem(registration);
  if (problem) throwFailedPrecondition(problem);

  const now = new Date();
  const published = await ClassRepository.findAll({ status: 'published' });
  const candidates = published.filter(
    (c) => !moveTargetProblem(c, registration, now)
  );
  const taken = await Promise.all(
    candidates.map((c) => RegistrationRepository.countByClassId(c.id))
  );

  return {
    targets: candidates
      .map((c, i) => ({
        classId: c.id,
        name: c.name,
        startsAt: getSortedSessions(c)[0].dateTime,
        sessionCount: c.sessions.length,
        priceCents: c.priceCents,
        openSpots: openSeats(c, taken[i]),
      }))
      .filter((t) => !moveSeatsProblem(t.openSpots, registration.quantity))
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()),
  };
}

/**
 * Square Labor and Team API service: timecards for approved staff hours.
 *
 * @see https://developer.squareup.com/docs/labor-api/what-it-does
 */
import { SquareError, type SquareClient } from 'square';

export interface CreateTimecardInput {
  /** The same key for the same shift, so a retry never pays twice. */
  idempotencyKey: string;
  locationId: string;
  teamMemberId: string;
  /** RFC 3339 with the location's offset. */
  startAt: string;
  endAt: string;
  hourlyRateCents: number;
}

/** Square answered and refused, so no timecard exists. */
export class TimecardRefusedError extends Error {}

export class LaborService {
  constructor(private readonly client: SquareClient) {}

  /** Active team members, by name. */
  async listTeamMembers(): Promise<Array<{ id: string; name: string }>> {
    const members: Array<{ id: string; name: string }> = [];
    let cursor: string | undefined;
    do {
      const page = await this.client.teamMembers.search({
        query: { filter: { status: 'ACTIVE' } },
        limit: 100,
        ...(cursor ? { cursor } : {}),
      });
      for (const member of page.teamMembers ?? []) {
        if (!member.id) continue;
        const name = [member.givenName, member.familyName].filter(Boolean).join(' ');
        members.push({ id: member.id, name: name || 'Unnamed team member' });
      }
      cursor = page.cursor;
    } while (cursor);
    return members.sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * A finished timecard under the team member's own job, at the given rate.
   *
   * Throws `TimecardRefusedError` when Square said no (such as hours that
   * overlap another timecard). Anything else, like a timeout, leaves it unknown
   * whether the timecard was made: repeat the call with the same key.
   */
  async createTimecard(input: CreateTimecardInput): Promise<string> {
    try {
      const { teamMember } = await this.client.teamMembers.get({
        teamMemberId: input.teamMemberId,
      });
      const job = teamMember?.wageSetting?.jobAssignments?.[0];
      const { timecard } = await this.client.labor.createTimecard({
        idempotencyKey: input.idempotencyKey,
        timecard: {
          locationId: input.locationId,
          teamMemberId: input.teamMemberId,
          startAt: input.startAt,
          endAt: input.endAt,
          wage: {
            ...(job?.jobTitle ? { title: job.jobTitle } : {}),
            ...(job?.jobId ? { jobId: job.jobId } : {}),
            hourlyRate: { amount: BigInt(input.hourlyRateCents), currency: 'USD' },
          },
        },
      });
      if (!timecard?.id) throw new Error('Square returned no timecard');
      return timecard.id;
    } catch (error) {
      if (
        error instanceof SquareError &&
        error.statusCode !== undefined &&
        error.statusCode >= 400 &&
        error.statusCode < 500 &&
        error.statusCode !== 408
      ) {
        throw new TimecardRefusedError(
          error.errors?.[0]?.detail ?? 'Square did not say why'
        );
      }
      throw error;
    }
  }
}

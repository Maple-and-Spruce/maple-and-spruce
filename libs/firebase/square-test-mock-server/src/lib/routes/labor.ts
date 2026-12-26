/**
 * Square mock routes for timecards (staff hours).
 *
 * - POST /v2/team-members/search
 * - GET  /v2/team-members/:teamMemberId
 * - POST /v2/labor/timecards
 *
 * Test controls:
 * - GET  /_mock/timecards             every timecard made
 * - POST /_mock/timecards/lose-answer the next timecard is made, but Square
 *                                     answers 503, as when a reply is lost
 *
 * It lies the way Square does where that matters: the same idempotency key
 * returns the first timecard, and hours that overlap one are refused.
 */
import { SquareMockServer } from '../square-mock-server';

type Wire = Record<string, unknown>;

const TEAM: Wire[] = [
  {
    id: 'TM-alder',
    given_name: 'Alder',
    family_name: 'Test',
    status: 'ACTIVE',
    wage_setting: {
      job_assignments: [{ job_title: 'Clerk', job_id: 'JOB-clerk', pay_type: 'HOURLY' }],
    },
  },
];

const timecards: Wire[] = [];
const byKey = new Map<string, Wire>();
/** How many answers to lose; the SDK itself retries a 503. */
let answersToLose = 0;

export function registerLaborRoutes(server: SquareMockServer): void {
  // `/_mock/reset` is answered by square.ts; clear this file's state first.
  server.post('/_mock/reset', () => {
    resetLaborState();
    return undefined;
  });

  server.get('/_mock/timecards', () => ({ status: 200, body: { timecards } }));

  server.post('/_mock/timecards/lose-answer', () => {
    answersToLose = 3;
    return { status: 200, body: {} };
  });

  server.post('/v2/team-members/search', () => ({ status: 200, body: { team_members: TEAM } }));

  server.get('/v2/team-members/:teamMemberId', (req) => {
    const member = TEAM.find((m) => m['id'] === req.params['teamMemberId']);
    return member
      ? { status: 200, body: { team_member: member } }
      : { status: 404, body: { errors: [{ category: 'INVALID_REQUEST_ERROR', code: 'NOT_FOUND' }] } };
  });

  server.post('/v2/labor/timecards', (req) => {
    const body = (req.body ?? {}) as Wire;
    const key = String(body['idempotency_key']);
    const wanted = body['timecard'] as Wire;
    let made = byKey.get(key);
    if (!made) {
      const time = (card: Wire, field: string) => Date.parse(String(card[field]));
      const overlaps = timecards.some(
        (card) =>
          card['team_member_id'] === wanted['team_member_id'] &&
          time(card, 'start_at') < time(wanted, 'end_at') &&
          time(wanted, 'start_at') < time(card, 'end_at')
      );
      if (overlaps) {
        return {
          status: 400,
          body: {
            errors: [
              {
                category: 'INVALID_REQUEST_ERROR',
                code: 'BAD_REQUEST',
                detail: 'The timecard overlaps an existing timecard.',
              },
            ],
          },
        };
      }
      made = { ...wanted, id: `TC-${timecards.length + 1}`, status: 'CLOSED', version: 1 };
      timecards.push(made);
      byKey.set(key, made);
    }
    if (answersToLose > 0) {
      answersToLose--;
      return {
        status: 503,
        body: { errors: [{ category: 'API_ERROR', code: 'SERVICE_UNAVAILABLE' }] },
      };
    }
    return { status: 200, body: { timecard: made } };
  });
}

export function resetLaborState(): void {
  timecards.length = 0;
  byKey.clear();
  answersToLose = 0;
}

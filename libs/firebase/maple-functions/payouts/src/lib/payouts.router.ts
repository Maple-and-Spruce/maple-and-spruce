/**
 * payouts — what M&S owes the people it pays, as one Cloud Function (ADR-029).
 *
 * Three kinds of payee:
 * - Class instructors are paid by statement, made whenever David chooses
 *   (per class, weekly, monthly), covering the finished class sessions no
 *   earlier statement has claimed (see `class-instructor-payout.ts` in the
 *   domain lib for the policy).
 * - Consigning artists are paid for their sales (`artist-payouts.ts`).
 * - Lesson teachers' earnings are reported, not yet recorded
 *   (`teacher-payouts.ts`).
 *
 * The app never moves money. It computes what is owed, and David records the
 * Square Payroll / Bill Pay payment he made against it.
 *
 * Every route spells out `requiringRole(Role.Admin)` rather than sharing a
 * helper: `tools/check-callable-roles.ts` reads the gate off the AST and
 * cannot see through a helper. Payouts are finance, so they are admin-only.
 */
import {
  Functions,
  Role,
  throwFailedPrecondition,
  throwInvalidArgument,
  throwNotFound,
} from '@maple/firebase/functions';
import {
  ClassInstructorStatementRepository,
  ClassRepository,
  InstructorRepository,
  RegistrationRepository,
  type StatementTransitionOutcome,
} from '@maple/firebase/database';
import {
  isPayoutDay,
  paidTotalForYear,
  paidTotalsByYear,
  statementStaleReasons,
  zonedDateKey,
  type ClassInstructorStatement,
  type ClassInstructorStatementDraft,
} from '@maple/ts/domain';
import {
  generateClassInstructorStatementValidation,
  markClassInstructorStatementPaidValidation,
  recordClassInstructorPaymentValidation,
} from '@maple/ts/validation';
import { payoutsApi } from '@maple/ts/firebase/api-contract';
import type {
  RecordClassInstructorPaymentRequest,
  RecordClassInstructorPaymentResponse,
} from '@maple/ts/firebase/api-types';
import { buildDrafts, buildPreviews, loadPayoutMonthData } from './class-instructor-payout-data';
import {
  generateArtistPayout,
  getArtistPayouts,
  markArtistPayoutPaid,
} from './artist-payouts';
import { emailPayoutSummary } from './payout-summary-email';
import { getTeacherPayouts } from './teacher-payouts';

function unwrap(outcome: StatementTransitionOutcome, id: string, verb: string): ClassInstructorStatement {
  if (outcome.kind === 'not-found') throwNotFound('Statement', id);
  if (outcome.kind === 'wrong-status') {
    throwFailedPrecondition(`Only a pending statement can be ${verb}; this one is ${outcome.status}`);
  }
  return outcome.statement;
}

const ALREADY_CLAIMED =
  'Some of these sessions were just put on another statement; refresh and try again';

/**
 * What a statement made now would hold: only sessions that have ended, and
 * that no statement has claimed. Undefined when there is nothing to draft.
 */
async function loadDraft(
  instructorId: string,
  throughDate: string | undefined
): Promise<ClassInstructorStatementDraft | undefined> {
  const now = new Date();
  const monthData = await loadPayoutMonthData(now, { instructorId });
  if (monthData.instructors.length === 0) throwNotFound('Instructor', instructorId);
  const [draft] = await buildDrafts(monthData, now, throughDate);
  return draft;
}

/** Refuse, with the reason, a draft that can't become a statement. */
function requirePayable(
  draft: ClassInstructorStatementDraft | undefined,
  throughDate: string | undefined
): ClassInstructorStatementDraft & { payRate: number } {
  if (!draft || draft.entries.length === 0) {
    throwFailedPrecondition(
      throughDate
        ? `Nothing unpaid for this instructor up to ${throughDate}`
        : 'Nothing unpaid for this instructor yet'
    );
  }
  if (draft.missingRateConfig || draft.payRate === undefined) {
    throwFailedPrecondition(
      'This instructor has no percentage pay rate; set one on their profile first'
    );
  }
  if (draft.totalOwedCents <= 0) {
    throwFailedPrecondition(
      'Refund adjustments cancel out what is owed so far; they carry to the next statement'
    );
  }
  return { ...draft, payRate: draft.payRate };
}

/**
 * The payment an earlier try of this same request recorded, if any. Its reply
 * may have been lost, so the summary email is offered again (it is only ever
 * queued once).
 */
async function recordedBefore(
  request: RecordClassInstructorPaymentRequest
): Promise<RecordClassInstructorPaymentResponse | undefined> {
  const statement = await ClassInstructorStatementRepository.findById(request.requestId);
  if (!statement) return undefined;
  if (statement.status !== 'paid' || statement.instructorId !== request.instructorId) {
    throwFailedPrecondition('This request was already used; refresh and try again');
  }
  return {
    outcome: 'recorded',
    statement,
    email: await emailPayoutSummary(statement, request.emailInstructor),
  };
}

export const payouts = Functions.router(payoutsApi, {
  previewClassInstructorPayouts: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(
      async (data) => {
        if (data.throughDate !== undefined && !isPayoutDay(data.throughDate)) {
          throwInvalidArgument('Through date must be YYYY-MM-DD');
        }
        const now = new Date();
        const [monthData, statements] = await Promise.all([
          loadPayoutMonthData(now),
          ClassInstructorStatementRepository.findAll(),
        ]);
        const drafts = await buildDrafts(monthData, now, data.throughDate);
        return {
          previews: buildPreviews(drafts, statements, monthData, now),
          ...(data.throughDate !== undefined && { throughDate: data.throughDate }),
        };
      }
    ),

  generateClassInstructorStatement: Functions.endpoint
    .requiringRole(Role.Admin)
    .validating(generateClassInstructorStatementValidation)
    .asRoute(
      async (data) => {
        const draft = requirePayable(
          await loadDraft(data.instructorId, data.throughDate),
          data.throughDate
        );

        // The transaction refuses if any of these sessions was claimed since
        // the draft was built, so a double click or two admins cannot pay a
        // session twice.
        const outcome = await ClassInstructorStatementRepository.generate(draft);
        if (outcome.kind === 'already-claimed') throwFailedPrecondition(ALREADY_CLAIMED);
        return { statement: outcome.statement };
      }
    ),

  getClassInstructorStatements: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(
      async (data) => {
        const statements = await ClassInstructorStatementRepository.findAll({
          instructorId: data.instructorId,
          month: data.month,
          status: data.status,
        });

        // The year total needs every paid statement, not just the filtered page.
        const year = Number(zonedDateKey(new Date()).slice(0, 4));
        const paid = await ClassInstructorStatementRepository.findAll({ status: 'paid' });
        const paidThisYearByInstructor: Record<string, number> = {};
        const paidByYearByInstructor: Record<string, Record<string, number>> = {};
        for (const instructorId of new Set(paid.map((s) => s.instructorId))) {
          paidThisYearByInstructor[instructorId] = paidTotalForYear(paid, instructorId, year);
          paidByYearByInstructor[instructorId] = paidTotalsByYear(paid, instructorId);
        }

        return { statements, paidThisYearByInstructor, paidByYearByInstructor };
      }
    ),

  getClassInstructorStatement: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(
      async (data) => {
        if (!data.id) throwInvalidArgument('Statement ID is required');
        const statement = await ClassInstructorStatementRepository.findById(data.id);
        if (!statement) throwNotFound('Statement', data.id);

        if (statement.status !== 'pending') return { statement, staleReasons: [] };

        const classIds = statement.classes.map((c) => c.classId);
        const [instructor, classes, registrations] = await Promise.all([
          InstructorRepository.findById(statement.instructorId),
          Promise.all(classIds.map((id) => ClassRepository.findById(id))),
          Promise.all(classIds.map((id) => RegistrationRepository.findByClassId(id))),
        ]);
        return {
          statement,
          staleReasons: statementStaleReasons(
            statement,
            classes.filter((c) => c !== undefined),
            registrations.flat()
          ),
          instructorEmail: instructor?.email?.trim() || null,
        };
      }
    ),

  markClassInstructorStatementPaid: Functions.endpoint
    .requiringRole(Role.Admin)
    .validating(markClassInstructorStatementPaidValidation)
    .asRoute(
      async (data) => {
        const outcome = await ClassInstructorStatementRepository.markPaid(data.id, {
          paidOn: data.paidOn,
          paymentMethod: data.paymentMethod,
          paymentReference: data.paymentReference?.trim() || undefined,
        });
        const statement = unwrap(outcome, data.id, 'marked paid');
        return { statement, email: await emailPayoutSummary(statement, data.emailInstructor) };
      }
    ),

  // "I paid this": generate and mark paid in one transaction. The statement's
  // id is the request's, so a double submit records one payment.
  recordClassInstructorPayment: Functions.endpoint
    .requiringRole(Role.Admin)
    .validating(recordClassInstructorPaymentValidation)
    .asRoute(
      async (data) => {
        const before = await recordedBefore(data);
        if (before) return before;

        const draft = await loadDraft(data.instructorId, data.throughDate);
        const totalOwedCents = draft?.totalOwedCents ?? 0;
        if (totalOwedCents !== data.expectedTotalCents) {
          // A second click can land after the first one has claimed everything.
          return (await recordedBefore(data)) ?? { outcome: 'amount-changed', totalOwedCents };
        }

        const outcome = await ClassInstructorStatementRepository.generate(
          requirePayable(draft, data.throughDate),
          {
            id: data.requestId,
            payment: {
              paidOn: data.paidOn,
              paymentMethod: data.paymentMethod,
              paymentReference: data.paymentReference?.trim() || undefined,
            },
          }
        );
        if (outcome.kind === 'already-claimed') throwFailedPrecondition(ALREADY_CLAIMED);
        return {
          outcome: 'recorded',
          statement: outcome.statement,
          email: await emailPayoutSummary(outcome.statement, data.emailInstructor),
        };
      }
    ),

  voidClassInstructorStatement: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(
      async (data) => {
        if (!data.id) throwInvalidArgument('Statement ID is required');
        const outcome = await ClassInstructorStatementRepository.void(data.id);
        return { statement: unwrap(outcome, data.id, 'voided') };
      }
    ),

  getArtistPayouts: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(getArtistPayouts),

  generateArtistPayout: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(generateArtistPayout),

  markArtistPayoutPaid: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(markArtistPayoutPaid),

  getTeacherPayouts: Functions.endpoint
    .requiringRole(Role.Admin)
    .asRoute(getTeacherPayouts),
}, {
  // Works out every instructor's pay from all their registrations. At the 256MB
  // default it ran out once in prod (2026-12-17), which ends a request partway.
  memory: '512MiB',
});

/**
 * runLessonBilling — plan lesson charges, then take the ones that are due (#81).
 *
 * Katie and Nathan were already vaulting a family's card in Square and charging
 * by hand every month. This does that on a schedule, from a rule they set once.
 *
 * The decision logic lives in `./run-lesson-billing.logic`, deliberately free of
 * Firestore and Square so the parts that move money can be tested directly. This
 * file is the wiring: repositories in, a Square client in, counters out.
 *
 * Uses the **Maple & Spruce** Square account, not Music Together's — lessons are
 * M&S revenue, and MT settles to a different business (legacy #791).
 *
 * Deployed to us-east4 via CI/CD (maple-square codebase — it needs the Square
 * SDK, so it belongs with the other Square work rather than in maple-core).
 */
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret, defineString } from 'firebase-functions/params';
import {
  Square,
  SQUARE_SECRET_NAMES,
  SQUARE_STRING_NAMES,
  paymentFailureKind,
} from '@maple/firebase/square';
import {
  InstructorRepository,
  InvoiceRepository,
  LessonBillingRuleRepository,
  LessonRatesConfigRepository,
  LessonRepository,
  LessonScheduledChargeRepository,
  StudentRepository,
} from '@maple/firebase/database';
import { invoicedLessonIds } from '@maple/ts/domain';
import type { Lesson, LessonScheduledCharge } from '@maple/ts/domain';
import type { RunLessonBillingResult } from '@maple/ts/firebase/api-types';
import { chargeDue, planCharges } from './run-lesson-billing.logic';

const TIMEZONE = 'America/New_York';

const squareSecretParams = SQUARE_SECRET_NAMES.map((name) => defineSecret(name));
const squareStringParams = SQUARE_STRING_NAMES.map((name) => defineString(name));

/**
 * Core run. Plans first, then charges — so a charge planned by this very run
 * whose due date has already passed (a backdated block, say) is taken in the
 * same pass rather than waiting a week.
 */
export async function executeLessonBilling(
  now: Date,
  square: Square,
  opts: { dryRun?: boolean } = {}
): Promise<RunLessonBillingResult> {
  const dryRun = opts.dryRun === true;

  const [
    students,
    rules,
    defaultRule,
    ratesConfig,
    allLessons,
    allCharges,
    allInvoices,
    instructors,
  ] =
    await Promise.all([
      StudentRepository.findAll(),
      LessonBillingRuleRepository.findAll(),
      LessonBillingRuleRepository.findDefault(),
      LessonRatesConfigRepository.get(),
      LessonRepository.findAll(),
      // Every charge, not just the scheduled ones: planning needs to know which
      // lessons are already spoken for, and a lesson paid ahead for (legacy #864) is
      // on a charge that is long since `paid`.
      LessonScheduledChargeRepository.findAll(),
      // Invoices count as "already billed" too, now that invoicing is
      // explicit — a lesson Katie invoiced must not also be charged (#101).
      InvoiceRepository.findAll(),
      // Each student is priced from their primary teacher's rates.
      InstructorRepository.findAll(),
    ]);

  const lessonsByStudent = new Map<string, Lesson[]>();
  for (const lesson of allLessons) {
    const bucket = lessonsByStudent.get(lesson.studentId) ?? [];
    bucket.push(lesson);
    lessonsByStudent.set(lesson.studentId, bucket);
  }

  const invoicedLessonIdsByStudent = new Map<string, Set<string>>();
  for (const invoice of allInvoices) {
    const ids = invoicedLessonIds([invoice]);
    if (ids.size === 0) continue;
    const bucket =
      invoicedLessonIdsByStudent.get(invoice.studentId) ?? new Set<string>();
    for (const id of ids) bucket.add(id);
    invoicedLessonIdsByStudent.set(invoice.studentId, bucket);
  }

  const chargesByStudent = new Map<string, LessonScheduledCharge[]>();
  for (const charge of allCharges) {
    const bucket = chargesByStudent.get(charge.studentId) ?? [];
    bucket.push(charge);
    chargesByStudent.set(charge.studentId, bucket);
  }

  const plan = await planCharges(students, {
    rules,
    defaultRule,
    rateByLength: ratesConfig.rateByLength,
    teacherRatesById: new Map(instructors.map((i) => [i.id, i])),
    lessonsByStudent,
    chargesByStudent,
    invoicedLessonIdsByStudent,
    // A dry run must not create charge documents either — a "planned" charge is
    // a promise to take money, not a preview.
    createIfAbsent: dryRun
      ? async () => ({ id: 'dry-run' })
      : (input) => LessonScheduledChargeRepository.createIfAbsent(input),
  });

  // Re-read after planning, so charges this very run created are taken in the
  // same pass. Only `scheduled` ones can be taken; everything else is terminal
  // or already in flight, and `chargeDue` re-checks the status anyway.
  const charges = await LessonScheduledChargeRepository.findAll({
    status: 'scheduled',
  });

  const studentById = new Map(students.map((s) => [s.id, s]));

  const taken = await chargeDue(
    charges,
    {
      claimLease: (id) => LessonScheduledChargeRepository.tryClaimLease(id),
      markPaid: (id, paymentId) =>
        LessonScheduledChargeRepository.markPaid(id, paymentId),
      markFailed: (id, error, failure) =>
        LessonScheduledChargeRepository.markFailed(id, error, failure),
      failureKind: paymentFailureKind,
      charge: async ({ customerId, cardId, amountCents, idempotencyKey }) => {
        const payment = await square.paymentsService.createPayment({
          sourceId: cardId,
          customerId,
          amountCents,
          idempotencyKey,
          locationId: square.locationId,
          note: 'Music lessons',
        });
        return payment.paymentId;
      },
      studentById,
      dryRun,
    },
    now
  );

  const result: RunLessonBillingResult = {
    studentsConsidered: plan.considered,
    chargesPlanned: plan.planned,
    chargesAlreadyPlanned: plan.alreadyPlanned,
    skippedNoRate: plan.skippedNoRate,
    lessonsAlreadyCovered: plan.lessonsAlreadyCovered,
    planningFailed: plan.planningFailed,
    charged: taken.charged,
    chargeFailed: taken.failed,
    skippedNoCard: taken.skippedNoCard,
    dryRun,
  };

  console.log(
    `[lesson-billing]${dryRun ? ' DRY RUN' : ''} ` +
      `${result.studentsConsidered} student(s): planned ${result.chargesPlanned}, ` +
      `already planned ${result.chargesAlreadyPlanned}, charged ${result.charged}, ` +
      `failed ${result.chargeFailed}, no card ${result.skippedNoCard}, ` +
      `no rate ${result.skippedNoRate}, ` +
      `already covered ${result.lessonsAlreadyCovered} lesson(s), ` +
      `planning failed for ${result.planningFailed} student(s)`
  );

  return result;
}

function buildSquare(): Square {
  const secrets = Object.fromEntries(
    squareSecretParams.map((s) => [s.name, s.value()])
  );
  const strings = Object.fromEntries(
    squareStringParams.map((s) => [s.name, s.value()])
  );
  return new Square(secrets, strings);
}

/**
 * Daily at 09:00 ET. Daily rather than weekly because a charge anchored "the
 * day before the first lesson" has to land on that day, not on whichever day
 * the job happens to run.
 *
 * Named for its library on purpose: CI derives the deploy filter from the
 * library directory name (`run-lesson-billing` -> `runLessonBilling`), so a
 * library whose name matches none of its exports fails the deploy outright.
 */
/**
 * Automatic charging is paused (#157). Nobody's card is charged unless someone
 * presses the button: Katie takes payment for the next lessons at the end of a
 * lesson, and the family sees it happen.
 *
 * The schedule stays deployed and does nothing, because deleting the function
 * would not stop it — CI never prunes a deployed function, so the old revision
 * would go on charging cards. `triggerLessonBilling` still runs the logic on
 * demand, and turning automation back on is putting the call back here.
 */
export const LESSON_AUTOPAY_PAUSED = true;

export const runLessonBilling = onSchedule(
  {
    schedule: '0 9 * * *',
    timeZone: TIMEZONE,
    region: 'us-east4',
    secrets: squareSecretParams,
  },
  async () => {
    if (LESSON_AUTOPAY_PAUSED) {
      console.log('[lesson-billing] automatic charging is paused (#157)');
      return;
    }
    await executeLessonBilling(new Date(), buildSquare());
  }
);

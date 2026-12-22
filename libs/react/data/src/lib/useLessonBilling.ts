'use client';

/**
 * Billing rules and scheduled charges (#81).
 *
 * One read serves both, because a charge is unreadable without the rule that
 * produced it — that is why `getLessonBilling` returns them together.
 */
import { useCallback, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  LessonBillingRule,
  LessonRateByLength,
  LessonScheduledCharge,
} from '@maple/ts/domain';
import type {
  ChargeLessonsNowRequest,
  ChargeLessonsNowResponse,
  GetLessonBillingRequest,
  GetLessonBillingResponse,
  UpdateLessonScheduledChargeRequest,
  UpdateLessonScheduledChargeResponse,
  SaveLessonBillingRuleRequest,
  SaveLessonBillingRuleResponse,
  RunLessonBillingRequest,
  RunLessonBillingResult,
} from '@maple/ts/firebase/api-types';
import { errorMessageFor } from '@maple/ts/domain';
import { callRoute } from './call-route';
import { useConfirmedRequestState } from './use-request-state';

const BILLING_KEY = ['lessonBilling'];

export interface LessonBillingData {
  rules: LessonBillingRule[];
  charges: LessonScheduledCharge[];
  /** The studio rate table, so a prepayment can be priced before it is taken. */
  rateByLength: LessonRateByLength;
}

function hydrate(charge: LessonScheduledCharge): LessonScheduledCharge {
  return {
    ...charge,
    dueAt: new Date(charge.dueAt),
    createdAt: new Date(charge.createdAt),
    updatedAt: new Date(charge.updatedAt),
    resolvedAt: charge.resolvedAt ? new Date(charge.resolvedAt) : undefined,
  };
}

/**
 * Billing rules, planned charges and the rate table, and the calls that take
 * or stop money.
 *
 * Confirmed, never remembered: it decides which lessons are offered for
 * charging and at what price. Every call that moves money is sent once.
 */
export function useLessonBilling(studentId?: string) {
  const queryClient = useQueryClient();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: [...BILLING_KEY, { studentId }],
    queryFn: async (): Promise<LessonBillingData> => {
      const billing = await callRoute<GetLessonBillingRequest, GetLessonBillingResponse>(
        'lessons', 'getLessonBilling', studentId ? { studentId } : {}
      );
      return {
        rules: billing.rules ?? [],
        charges: (billing.charges ?? []).map(hydrate),
        rateByLength: billing.rateByLength ?? {},
      };
    },
    staleTime: 0,
  });

  /** Resolves once reloaded. Never rejects, so it cannot make a payment look failed. */
  const refetch = useCallback(
    () => queryClient.invalidateQueries({ queryKey: BILLING_KEY }),
    [queryClient]
  );

  /** Resolves to the error message when it could not be stopped, else null. */
  const stopCharge = useCallback(
    async (
      id: string,
      status: 'cancelled' | 'waived',
      waivedReason?: string
    ): Promise<string | null> => {
      setPendingId(id);
      setActionError(null);
      try {
        await callRoute<UpdateLessonScheduledChargeRequest, UpdateLessonScheduledChargeResponse>(
          'lessons', 'updateLessonScheduledCharge', { id, status, waivedReason });
        await refetch();
        return null;
      } catch (error) {
        const message = errorMessageFor(error, 'Could not stop that charge');
        setActionError(message);
        // Often because it already moved on. Show where it got to.
        await refetch();
        return message;
      } finally {
        setPendingId(null);
      }
    },
    [refetch]
  );

  /**
   * Take money now, for a block of lessons a family is paying ahead for (legacy #864).
   *
   * Resolves to the error message when it is refused, and null when the money
   * moved — the caller needs to know which, because a declined card is
   * something to say to the family standing there, not a toast to dismiss.
   *
   * `amountCents` is sent back as `expectedAmountCents`: if the server prices
   * those lessons differently it refuses rather than charging an amount nobody
   * agreed to.
   *
   * Reloads either way. A failed charge is kept and holds its lessons, and the
   * student page has to know, so it can offer to settle that charge instead of
   * charging for the lessons after it.
   */
  const chargeNow = useCallback(
    async (input: {
      studentId: string;
      lessonIds?: string[];
      lessonCount?: number;
      amountCents?: number;
      note?: string;
      retryChargeId?: string;
    }): Promise<string | null> => {
      setPendingId(input.retryChargeId ?? input.studentId);
      setActionError(null);
      try {
        await callRoute<ChargeLessonsNowRequest, ChargeLessonsNowResponse>(
          'lessonPayments', 'chargeLessonsNow', {
          studentId: input.studentId,
          lessonIds: input.lessonIds,
          lessonCount: input.lessonCount,
          expectedAmountCents: input.amountCents,
          note: input.note,
          retryChargeId: input.retryChargeId,
        });
        await refetch();
        return null;
      } catch (error) {
        const message =
          errorMessageFor(error, 'Could not take that payment');
        setActionError(message);
        await refetch();
        return message;
      } finally {
        setPendingId(null);
      }
    },
    [refetch]
  );

  /**
   * Create or edit a rule (#107).
   *
   * Resolves to the error message when the server refuses, and null when it
   * saved — a rule is a standing instruction to take money, so a refusal has to
   * reach the form rather than a toast that scrolls away.
   */
  const saveRule = useCallback(
    async (input: SaveLessonBillingRuleRequest): Promise<string | null> => {
      setPendingId(input.id ?? 'new-rule');
      setActionError(null);
      try {
        await callRoute<SaveLessonBillingRuleRequest, SaveLessonBillingRuleResponse>(
          'lessons', 'saveLessonBillingRule', input);
        await refetch();
        return null;
      } catch (error) {
        const message =
          errorMessageFor(error, 'Could not save that rule');
        setActionError(message);
        return message;
      } finally {
        setPendingId(null);
      }
    },
    [refetch]
  );

  /**
   * Run the billing job now, or preview what it would do.
   *
   * `dryRun` reports the same counters and writes nothing, which is the only way
   * to find out what a rule will do without waiting for 09:00 and finding out by
   * charging somebody.
   */
  const runBilling = useCallback(
    async (opts: { dryRun: boolean }): Promise<RunLessonBillingResult | null> => {
      setPendingId(opts.dryRun ? 'preview-run' : 'billing-run');
      setActionError(null);
      try {
        const result = await callRoute<RunLessonBillingRequest, RunLessonBillingResult>(
          'lessonPayments', 'triggerLessonBilling', { dryRun: opts.dryRun });
        // A real run plans and takes charges, so the screen behind it is stale.
        if (!opts.dryRun) await refetch();
        return result;
      } catch (error) {
        setActionError(
          errorMessageFor(error, 'Could not run the billing job')
        );
        // A run that broke off part way may have charged some cards.
        if (!opts.dryRun) await refetch();
        return null;
      } finally {
        setPendingId(null);
      }
    },
    [refetch]
  );

  return {
    billingState: useConfirmedRequestState(query, 'Could not load the billing schedule'),
    pendingId,
    actionError,
    stopCharge,
    chargeNow,
    saveRule,
    runBilling,
    refetch,
  };
}

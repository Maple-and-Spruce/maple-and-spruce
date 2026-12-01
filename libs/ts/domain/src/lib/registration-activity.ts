import type { RegistrationStatus } from './registration';

/**
 * What happened to a registration's seat or money.
 *
 * - `cancelled`: cancelled, with no refund
 * - `refunded`: staff refunded it through the portal
 * - `recorded-refunded-in-square`: staff recorded a refund already made in Square
 * - `refund-failed`: staff tried to refund it and the refund did not (all) go through
 * - `refunded-in-square`: Square reported a refund made outside the portal
 * - `status-changed`: staff changed the status some other way
 */
export const REGISTRATION_ACTIVITY_TYPES = [
  'cancelled',
  'refunded',
  'recorded-refunded-in-square',
  'refund-failed',
  'refunded-in-square',
  'status-changed',
] as const;

export type RegistrationActivityType =
  (typeof REGISTRATION_ACTIVITY_TYPES)[number];

/**
 * One entry in a registration's history. Append-only: stored as a child
 * document of the registration and never edited, so what staff chose stays
 * readable after the registration itself changes again.
 */
export interface RegistrationActivity {
  id: string;
  type: RegistrationActivityType;
  at: Date;
  /** Who did it. Absent when Square reported it. */
  actorUid?: string;
  actorEmail?: string;
  /** The registration's status before and after. */
  fromStatus?: RegistrationStatus;
  toStatus?: RegistrationStatus;
  /** Money that went back, in cents (tax-inclusive). */
  amountCents?: number;
  squareRefundIds?: string[];
  /** Why a refund failed. */
  error?: string;
}

export type CreateRegistrationActivityInput = Omit<RegistrationActivity, 'id'>;

/** What is left to refund of what the customer paid, in cents. */
export function refundableAmountCents(registration: {
  pricePaidCents: number;
  refundedAmountCents?: number;
}): number {
  return Math.max(
    0,
    registration.pricePaidCents - (registration.refundedAmountCents ?? 0)
  );
}

function dollars(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

/** One line saying what happened, for the history list. */
export function describeRegistrationActivity(
  activity: RegistrationActivity
): string {
  const amount =
    activity.amountCents !== undefined ? ` ${dollars(activity.amountCents)}` : '';
  switch (activity.type) {
    case 'cancelled':
      return 'Cancelled without a refund';
    case 'refunded':
      return activity.fromStatus === 'cancelled'
        ? `Refunded${amount} after cancelling`
        : `Cancelled and refunded${amount}`;
    case 'recorded-refunded-in-square':
      return `Recorded as already refunded in Square:${amount}`;
    case 'refund-failed':
      return activity.amountCents
        ? `Refund failed after${amount} went back`
        : 'Refund failed';
    case 'refunded-in-square':
      return `Square reported a refund of${amount}`;
    case 'status-changed':
      return `Status changed from ${activity.fromStatus ?? 'unknown'} to ${activity.toStatus ?? 'unknown'}`;
  }
}

import type { RegistrationStatus } from './registration';

/**
 * What happened to a registration's seat or money.
 *
 * - `cancelled`: cancelled, with no refund
 * - `refunded`: staff refunded it through the portal, in full or in part
 * - `recorded-refunded-in-square`: staff recorded a refund already made in Square
 * - `refund-failed`: staff tried to refund it and the refund did not (all) go through
 * - `refunded-in-square`: Square reported a refund made outside the portal
 * - `moved-to`: staff moved it to another class; that registration has the payment
 * - `moved-from`: this registration was created by such a move
 * - `status-changed`: staff changed the status some other way
 */
export const REGISTRATION_ACTIVITY_TYPES = [
  'cancelled',
  'refunded',
  'recorded-refunded-in-square',
  'refund-failed',
  'refunded-in-square',
  'moved-to',
  'moved-from',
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
  /** Who did it. Absent when Square reported it, or the customer did it. */
  actorUid?: string;
  actorEmail?: string;
  /** The customer did it themselves on the website's cancel page. */
  byCustomer?: boolean;
  /** The registration's status before and after. */
  fromStatus?: RegistrationStatus;
  toStatus?: RegistrationStatus;
  /** Money that went back, in cents (tax-inclusive). */
  amountCents?: number;
  squareRefundIds?: string[];
  /** Why a refund failed. */
  error?: string;
  /** The registration on the other side of a move. */
  otherRegistrationId?: string;
  /** The class on the other side of a move, and how it read at the time. */
  otherClassId?: string;
  otherClassLabel?: string;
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

/** Half of what is left to refund, rounded to the nearest cent. */
export function halfRefundCents(registration: {
  pricePaidCents: number;
  refundedAmountCents?: number;
}): number {
  return Math.round(refundableAmountCents(registration) / 2);
}

/**
 * Why `amountCents` cannot be refunded on a registration with
 * `refundableCents` left, or undefined when it can.
 */
export function refundAmountError(
  amountCents: number,
  refundableCents: number
): string | undefined {
  if (!Number.isInteger(amountCents)) {
    return 'Refund amount must be a whole number of cents';
  }
  if (amountCents <= 0) return 'Refund amount must be more than $0.00';
  if (amountCents > refundableCents) {
    return `Refund amount cannot be more than ${dollars(refundableCents)}`;
  }
  return undefined;
}

/**
 * Cents from what staff typed as dollars ("39.75", "$40", "1,200"), or NaN
 * when it is not an amount.
 */
export function parseDollarsToCents(text: string): number {
  const cleaned = text.trim().replace(/^\$/, '').replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return NaN;
  return Math.round(parseFloat(cleaned) * 100);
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
  if (activity.byCustomer) {
    switch (activity.type) {
      case 'cancelled':
        return 'Cancelled online by the customer, nothing to refund';
      case 'refunded':
        return `Cancelled online by the customer and refunded${amount}`;
      case 'refund-failed':
        return activity.amountCents
          ? `Customer cancelled online, but the refund failed after${amount} went back`
          : 'Customer cancelled online, but the refund failed';
    }
  }
  switch (activity.type) {
    case 'cancelled':
      return 'Cancelled without a refund';
    case 'refunded': {
      // A partial refund leaves the registration cancelled, not refunded.
      const partial = activity.toStatus === 'cancelled';
      if (activity.fromStatus === 'cancelled') {
        return `${partial ? 'Partly refunded' : 'Refunded'}${amount} after cancelling`;
      }
      return `Cancelled and ${partial ? 'partly ' : ''}refunded${amount}`;
    }
    case 'recorded-refunded-in-square':
      return `Recorded as already refunded in Square:${amount}`;
    case 'refund-failed':
      return activity.amountCents
        ? `Refund failed after${amount} went back`
        : 'Refund failed';
    case 'refunded-in-square':
      return `Square reported a refund of${amount}`;
    case 'moved-to':
      return `Moved to ${activity.otherClassLabel ?? 'another class'}, no refund`;
    case 'moved-from':
      return `Moved from ${activity.otherClassLabel ?? 'another class'}`;
    case 'status-changed':
      return `Status changed from ${activity.fromStatus ?? 'unknown'} to ${activity.toStatus ?? 'unknown'}`;
  }
}

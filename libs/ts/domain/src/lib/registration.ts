/**
 * Registration domain types
 *
 * Represents a customer's registration for a class.
 * Full implementation in Phase 3c - this is a placeholder for type definitions.
 *
 * Future payments will use Square (consistent with existing POS integration).
 */
import type { CancellationReason } from './cancellation-reason';

/**
 * Registration lifecycle status
 */
export type RegistrationStatus =
  | 'pending' // Payment initiated but not confirmed
  | 'confirmed' // Payment successful, registration complete
  | 'cancelled' // Customer cancelled (may be refunded)
  | 'refunded' // Full refund issued
  | 'no-show'; // Customer didn't attend

/**
 * Channel the registration was created through.
 * Used for reporting and to gate the dedup logic in the Square POS webhook
 * (a `web` registration's Square order carries metadata so the POS handler
 * skips it).
 */
export type RegistrationSource =
  | 'web' // Customer self-registered on the public Webflow site
  | 'pos'; // Staff rang up the class on Square POS in person

/**
 * How a web registration was paid, as the checkout form reported it. Used to
 * see how often each way is chosen, and to spot one failing. Advisory: the
 * server does not check it against Square.
 *
 * `gift_card` means a gift card covered all of it. A gift card that covered
 * part records how the rest was paid, with `giftCardPaidCents` beside it.
 */
export type CheckoutPaymentMethod =
  | 'card'
  | 'apple_pay'
  | 'google_pay'
  | 'gift_card';

const CHECKOUT_PAYMENT_METHODS: readonly CheckoutPaymentMethod[] = [
  'card',
  'apple_pay',
  'google_pay',
  'gift_card',
];

/** A stored or requested payment method, or undefined if it is not one. */
export function parseCheckoutPaymentMethod(
  raw: unknown
): CheckoutPaymentMethod | undefined {
  return CHECKOUT_PAYMENT_METHODS.find((method) => method === raw);
}

/**
 * Additional person included on a registration beyond the registrant.
 * Both fields are optional — the registrant may add a row to reserve a
 * spot for a friend without supplying their info.
 */
export interface Attendee {
  name?: string;
  email?: string;
}

/**
 * A seat booked for someone else as a gift.
 *
 * The buyer stays the `customer`: they paid, get the receipt and can cancel.
 * The recipient is who comes to class, so staff lists show their name.
 */
export interface RegistrationGift {
  recipientName: string;
  /** Only when we email the gift to them. */
  recipientEmail?: string;
  /** Printed on the card. */
  message?: string;
  /** `buyer`: only the buyer is emailed, so it can stay a surprise. */
  sendTo: 'recipient' | 'buyer';
  /**
   * The secret in the buyer's link to the printable card. The card shows no
   * code and spends nothing, so it is kept as is.
   */
  printToken?: string;
}

/** Who takes the first seat: the gift's recipient, or the customer. */
export function registrationAttendeeName(
  registration: Pick<Registration, 'customerName' | 'gift'>
): string {
  return registration.gift?.recipientName ?? registration.customerName;
}

/**
 * Registration entity - customer signed up for a class
 */
export interface Registration {
  id: string;
  /** Class being registered for */
  classId: string;
  /** Customer email (primary identifier) */
  customerEmail: string;
  /** Customer name */
  customerName: string;
  /** Customer phone (optional) */
  customerPhone?: string;
  /**
   * The customer ticked "Add me to your mailing list" at checkout. Only `true` is
   * consent to marketing email; absent means they were never asked (#35).
   */
  marketingOptIn?: boolean;
  /**
   * What MailerLite answered to that opt-in: `added`, or `refused` for someone
   * who had unsubscribed (or a bad address). Absent means it has not got
   * through yet, and the daily job tries again.
   */
  marketingOptInResult?: 'added' | 'refused';
  /**
   * The two "Text me" boxes at checkout: class reminders, and one request for
   * a review. Only `true` is consent to that kind of text; absent means never
   * asked.
   */
  textReminderOptIn?: boolean;
  textReviewOptIn?: boolean;
  /**
   * Number of spots. Server derives this from `1 + additionalAttendees.length`
   * so capacity rollups, pricing, and admin views keep working unchanged.
   */
  quantity: number;
  /**
   * Extra people beyond the registrant. Empty/absent = solo registration.
   * Attendees with an `email` receive a class-details-only confirmation.
   */
  additionalAttendees?: Attendee[];
  /** Set when the first seat is a gift for someone else. */
  gift?: RegistrationGift;
  /**
   * Private-hours classes only: the start of the hour this group booked. It
   * equals one of the class's session `dateTime`s. One active registration
   * holds an hour; `quantity` is always 1. Absent for seat classes.
   */
  slotStart?: Date;
  /**
   * Private-hours classes only: roughly how many people are coming, as the
   * host told us. Bounded by the class's `capacity` (largest group). Not
   * priced: the group pays one price for the hour.
   */
  groupSize?: number;
  /** Total amount paid in cents (includes tax) */
  pricePaidCents: number;
  /** Post-discount, pre-tax amount in cents */
  subtotalCents: number;
  /** Sales tax amount in cents */
  taxAmountCents: number;
  /** Tax rate applied as percentage (e.g., 6.0 for 6%) */
  taxRatePercent: number;
  /** Square payment ID (for refunds, reconciliation) */
  squarePaymentId?: string;
  /** Square order ID */
  squareOrderId?: string;
  /** Square receipt URL (for customer payment receipt) */
  squareReceiptUrl?: string;
  /** How the buyer paid on the web checkout. Absent before 2026-12 and on POS. */
  paymentMethod?: CheckoutPaymentMethod;
  /**
   * Gift card payments (#301). Set only when a gift card paid for some or all
   * of the registration; a registration paid by card alone has none of these.
   *
   * `squarePaymentId` stays the payment to refund to the card (or, when the
   * gift card paid everything, the gift card payment itself), and
   * `squareGiftCardPaymentId` is the gift card's share.
   */
  squareGiftCardPaymentId?: string;
  /** Square gift card id that paid. */
  giftCardId?: string;
  /** Last 4 digits of that gift card's number. Never the full number. */
  giftCardLast4?: string;
  /** What came off the gift card, in cents (tax included). */
  giftCardPaidCents?: number;
  /** What the card paid alongside the gift card, in cents (tax included). */
  cardPaidCents?: number;
  /**
   * What the studio covered for a class certificate (pre-tax, in cents). It
   * is a discount on the Square order named "Class certificate". Nobody paid
   * it, so it is never refunded. `subtotalCents` is NOT reduced by it, so
   * instructor payouts are worked out as if the family paid the full price
   * (the studio absorbs it) until #296 decides otherwise.
   */
  classCertificateCoverCents?: number;
  /** Discount/coupon code applied */
  discountCode?: string;
  /** Discount amount in cents */
  discountAmountCents?: number;
  /** Registration status */
  status: RegistrationStatus;
  /**
   * When the registration became fully refunded, through the app or in the
   * Square dashboard. Unset while only part of the payment has been refunded:
   * instructor payouts read a set `refundedAt` as "this seat was refunded".
   */
  refundedAt?: Date;
  /**
   * Total refunded so far in cents (tax-inclusive, as charged). Cumulative
   * across refunds, so a partial refund leaves it below `pricePaidCents`.
   */
  refundedAmountCents?: number;
  /** Square refund ID of the refund that completed it, for reconciliation. */
  squareRefundId?: string;
  /**
   * Every Square refund already counted into `refundedAmountCents`. The Square
   * webhook checks it so a redelivered event, or the echo of a refund the app
   * made itself, is not counted twice.
   */
  squareRefundIds?: string[];
  /** When the most recent refund (full or partial) was recorded. */
  lastRefundAt?: Date;
  /**
   * A Square refund that could not be pinned on this registration: it was
   * made against a payment this registration shares (a POS sale with other
   * classes or shop items on it), and Square does not say which items were
   * refunded. Nothing about the registration changes until someone decides;
   * it shows on the Home Inbox as `refund-review`. Cleared when the
   * registration is cancelled as already refunded in Square.
   */
  refundReviewAt?: Date;
  /** The amount of that refund, in cents (tax-inclusive). */
  refundReviewAmountCents?: number;
  /** The Square id of that refund. */
  refundReviewId?: string;
  /**
   * When a customer's cancellation from the website's cancel page was handed
   * to Katie, because it could not be refunded online. It shows on the Home
   * Inbox as `cancellation-request` until Katie cancels the registration
   * (which refunds it) or marks the item done.
   */
  cancellationRequestedAt?: Date;
  /**
   * Why the customer cancelled, as they picked it on the website's cancel page.
   * Absent when staff cancelled it, or it was cancelled before 2026-12-28.
   */
  cancellationReason?: CancellationReason;
  /**
   * Staff moved this registration to another class (`moveRegistration`): it is
   * `cancelled`, and the registration named here now holds the seat AND the
   * payment. Both share one `squarePaymentId`, so anything counting money must
   * skip this one (`isMovedAway`).
   */
  movedToRegistrationId?: string;
  /** The class it was moved to. */
  movedToClassId?: string;
  /** When it was moved away. */
  movedAt?: Date;
  /** The registration this one was moved from, which it took the payment over from. */
  movedFromRegistrationId?: string;
  /** The class it was moved from. */
  movedFromClassId?: string;
  /** Human-readable confirmation number (e.g. MS-XXXXXX) shown to the buyer. */
  confirmationNumber?: string;
  /**
   * Channel the registration came from. Defaults to `'web'` for any record
   * predating the field — see `docToRegistration` for the back-compat read.
   */
  source: RegistrationSource;
  /**
   * The customer's note from checkout (dietary restrictions, accessibility
   * needs), kept as they wrote it: `updateRegistration` refuses to change it.
   */
  notes?: string;
  /**
   * Staff's own notes on the registration ("called, table by the door is
   * set"). Admin-only; separate from the customer's `notes` (#326).
   */
  staffNotes?: string;
  /** Confirmation email sent */
  confirmationSentAt?: Date;
  /**
   * When staff were emailed about the customer's note on this registration
   * (#327). Set once by the confirmation trigger; never by create/update.
   */
  noteAlertSentAt?: Date;
  /**
   * Most recent day-of class reminder email sent for this registration.
   * Used as the simple "any reminder ever sent?" sentinel.
   */
  reminderSentAt?: Date;
  /**
   * Per-session reminder timestamps for multi-session classes.
   * Key: session start `dateTime` as ISO 8601 string. Value: when the
   * reminder for that session was queued.
   *
   * Only `sendClassReminders` writes to this map. It's the source of truth
   * for idempotency — a reminder is sent only when the key is missing for
   * today's session.
   */
  reminderSentForSessions?: Record<string, Date>;
  /**
   * When the day-after email (thank you, review link) was queued. Only
   * `sendClassReminders` writes it. It also stops a repeat customer being
   * asked for a review after every class.
   */
  followUpSentAt?: Date;
  /**
   * When each of the two texts per class went out (`class-texts.ts`). Our
   * published terms promise no more than these two.
   */
  textReminderSentAt?: Date;
  textReviewSentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Input for creating a new registration
 */
export type CreateRegistrationInput = Omit<
  Registration,
  | 'id'
  | 'createdAt'
  | 'updatedAt'
  | 'confirmationSentAt'
  | 'noteAlertSentAt'
  | 'reminderSentAt'
  | 'reminderSentForSessions'
  | 'followUpSentAt'
  | 'textReminderSentAt'
  | 'textReviewSentAt'
  | 'marketingOptInResult'
  | 'refundedAt'
  | 'refundedAmountCents'
  | 'squareRefundId'
  | 'squareRefundIds'
  | 'lastRefundAt'
  | 'refundReviewAt'
  | 'refundReviewAmountCents'
  | 'refundReviewId'
  | 'cancellationRequestedAt'
  | 'cancellationReason'
  | RegistrationMoveField
>;

/** Written only by a move, never by a create or an edit. */
type RegistrationMoveField =
  | 'movedToRegistrationId'
  | 'movedToClassId'
  | 'movedAt'
  | 'movedFromRegistrationId'
  | 'movedFromClassId';

/**
 * Input for updating a registration (e.g., status change, refund)
 */
export type UpdateRegistrationInput = Partial<
  Omit<
    Registration,
    'id' | 'createdAt' | 'updatedAt' | 'classId' | RegistrationMoveField
  >
> & {
  id: string;
};

/**
 * Check if a registration is in a confirmed state (customer will attend)
 */
export function isRegistrationConfirmed(registration: Registration): boolean {
  return registration.status === 'confirmed';
}

/**
 * Check if a registration can be refunded
 */
export function canRefundRegistration(registration: Registration): boolean {
  return (
    registration.status === 'confirmed' || registration.status === 'cancelled'
  );
}

/**
 * What the student paid for the class itself: after any discount, before
 * sales tax. This is the revenue an instructor's share is taken from.
 *
 * `subtotalCents` is already post-discount, and `pricePaidCents` includes
 * tax, so neither the discount nor the tax is applied again here.
 */
export function getNetAmountPaid(registration: Registration): number {
  return registration.subtotalCents;
}

/** A completed Square refund against a registration's payment. */
export interface SquareRefundInput {
  refundId: string;
  /** Tax-inclusive, as refunded. */
  amountCents: number;
  /** When the refund was made. */
  at: Date;
}

/**
 * What a refund did to a registration:
 * - `full`: the refunds now cover what was paid, so it is `refunded`
 * - `partial`: some money went back; the student stays enrolled
 * - `duplicate`: this refund was already counted (a redelivered webhook, or
 *   the echo of a refund the app made itself), so nothing changes
 */
export type SquareRefundOutcome = 'full' | 'partial' | 'duplicate';

export type SquareRefundUpdates = Pick<
  Registration,
  'refundedAmountCents' | 'squareRefundIds' | 'lastRefundAt'
> &
  Partial<Pick<Registration, 'status' | 'refundedAt' | 'squareRefundId'>>;

/**
 * Fold one Square refund into a registration. Pure, so the Firestore
 * transaction that runs it and its spec agree on one rule.
 *
 * Refunds are cumulative: two partial refunds that add up to the price make
 * the registration refunded. A partial refund changes no status, because the
 * student keeps their seat and the instructor keeps their share until someone
 * decides otherwise (it surfaces on the Home Inbox as `refund-partial`).
 */
export function applySquareRefundToRegistration(
  registration: Pick<
    Registration,
    | 'status'
    | 'pricePaidCents'
    | 'refundedAmountCents'
    | 'refundedAt'
    | 'squareRefundId'
    | 'squareRefundIds'
  >,
  refund: SquareRefundInput
): { outcome: 'duplicate' } | {
  outcome: 'full' | 'partial';
  updates: SquareRefundUpdates;
} {
  const seen = registration.squareRefundIds ?? [];
  if (
    seen.includes(refund.refundId) ||
    registration.squareRefundId === refund.refundId
  ) {
    return { outcome: 'duplicate' };
  }

  const refundedAmountCents =
    (registration.refundedAmountCents ?? 0) + Math.max(0, refund.amountCents);
  const updates: SquareRefundUpdates = {
    refundedAmountCents,
    squareRefundIds: [...seen, refund.refundId],
    lastRefundAt: refund.at,
  };

  if (refundedAmountCents < registration.pricePaidCents) {
    return { outcome: 'partial', updates };
  }

  updates.status = 'refunded';
  if (!registration.refundedAt) updates.refundedAt = refund.at;
  if (!registration.squareRefundId) updates.squareRefundId = refund.refundId;
  return { outcome: 'full', updates };
}

/**
 * Part of the payment has gone back but the registration is still active:
 * the case someone has to look at by hand.
 */
export function hasOpenPartialRefund(
  registration: Pick<Registration, 'status' | 'refundedAmountCents'>
): boolean {
  return (
    (registration.refundedAmountCents ?? 0) > 0 &&
    registration.status !== 'refunded' &&
    registration.status !== 'cancelled'
  );
}

/**
 * Whether a Square refund can be applied to the registrations its payment
 * matched without a person deciding.
 *
 * Square's refund event carries an amount but no itemization. A web checkout
 * is one payment for one class registration, so the refund can only be for
 * that. A POS sale is not: `processPosSale` writes one registration per class
 * line, all on the sale's payment, and the same sale can include shop items.
 * A $100 refund on such a sale may be for a pot, not the class, so applying it
 * would take away a seat and the instructor's pay. Those are flagged instead.
 */
export function isSquareRefundUnambiguous(
  matches: ReadonlyArray<Pick<Registration, 'source'>>
): boolean {
  return matches.length === 1 && matches[0].source !== 'pos';
}

/**
 * Whether any of the registrations already accounts for this refund: the app
 * made it (`cancelRegistration` records its id), or an earlier delivery of the
 * same event was applied or flagged.
 */
export function isSquareRefundRecorded(
  matches: ReadonlyArray<Pick<Registration, 'squareRefundId' | 'squareRefundIds'>>,
  refundId: string
): boolean {
  return matches.some(
    (r) =>
      r.squareRefundId === refundId ||
      (r.squareRefundIds ?? []).includes(refundId)
  );
}

export type SquareRefundReviewUpdates = Required<
  Pick<
    Registration,
    | 'squareRefundIds'
    | 'lastRefundAt'
    | 'refundReviewAt'
    | 'refundReviewAmountCents'
    | 'refundReviewId'
  >
>;

/**
 * Flag a refund for review on one registration it might belong to. Status and
 * `refundedAmountCents` are left alone; only the refund is noted, and its id
 * is remembered so a redelivery is a no-op.
 */
export function flagSquareRefundForReview(
  registration: Pick<Registration, 'squareRefundId' | 'squareRefundIds'>,
  refund: SquareRefundInput
):
  | { outcome: 'duplicate' }
  | { outcome: 'flagged'; updates: SquareRefundReviewUpdates } {
  if (isSquareRefundRecorded([registration], refund.refundId)) {
    return { outcome: 'duplicate' };
  }
  return {
    outcome: 'flagged',
    updates: {
      squareRefundIds: [...(registration.squareRefundIds ?? []), refund.refundId],
      lastRefundAt: refund.at,
      refundReviewAt: refund.at,
      refundReviewAmountCents: Math.max(0, refund.amountCents),
      refundReviewId: refund.refundId,
    },
  };
}

/** A flagged refund someone still has to look at. */
export function hasOpenRefundReview(
  registration: Pick<Registration, 'status' | 'refundReviewAt'>
): boolean {
  return (
    registration.refundReviewAt !== undefined &&
    registration.status !== 'refunded' &&
    registration.status !== 'cancelled'
  );
}

/**
 * What to record as refunded when a registration is cancelled as "already
 * refunded in Square": the flagged refund's amount when there is one and it
 * fits the price, otherwise the whole price (a dashboard refund from before
 * the webhook was subscribed, which nothing recorded).
 */
export function refundedInSquareAmountCents(
  registration: Pick<Registration, 'pricePaidCents' | 'refundReviewAmountCents'>
): number {
  const flagged = registration.refundReviewAmountCents;
  return flagged !== undefined && flagged > 0 && flagged <= registration.pricePaidCents
    ? flagged
    : registration.pricePaidCents;
}

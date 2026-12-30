/**
 * Registration API request/response types
 *
 * Types for Firebase Cloud Function calls related to class registrations.
 * These are shared between client and server for type-safe API calls.
 */
import type {
  CancellationReason,
  Registration,
  UpdateRegistrationInput,
  RegistrationStatus,
  RegistrationSource,
  Attendee,
  RegistrationGift,
  RegistrationActivity,
  CheckoutPaymentMethod,
} from '@maple/ts/domain';
import type { InlineAgreementSigningData } from './agreement.types';
import type { MetaAttributionPayload } from './meta-attribution.types';
import type { GaAttributionPayload } from './ga-attribution.types';

// ============================================================================
// Get Registrations (Admin)
// ============================================================================

export interface GetRegistrationsRequest {
  /** Filter by class ID */
  classId?: string;
  /** Filter by status */
  status?: RegistrationStatus;
  /** Filter by customer email */
  customerEmail?: string;
  /** Filter by registration channel (web vs in-person POS) */
  source?: RegistrationSource;
}

export interface GetRegistrationsResponse {
  registrations: Registration[];
}

// ============================================================================
// Get Registration by ID (Admin)
// ============================================================================

export interface GetRegistrationRequest {
  id: string;
}

export interface GetRegistrationResponse {
  registration: Registration;
  /** What staff and Square did to it, newest first. */
  activity: RegistrationActivity[];
}

// ============================================================================
// Update Registration (Admin)
// ============================================================================

export interface UpdateRegistrationRequest extends UpdateRegistrationInput {}

export interface UpdateRegistrationResponse {
  registration: Registration;
}

// ============================================================================
// Cancel Registration (Admin - with optional refund; also refunds one that was
// cancelled without a refund)
// ============================================================================

export interface CancelRegistrationRequest {
  id: string;
  /** Issue a refund via Square */
  refund?: boolean;
  /**
   * With `refund`: how much to give back, in cents (tax-inclusive), when it is
   * less than everything left. A partial refund still cancels the
   * registration, and what is left can be refunded later. Omit for a full
   * refund. Must be a whole number between 1 and what is left to refund.
   */
  refundCents?: number;
  /**
   * The money already went back in the Square dashboard: mark the
   * registration refunded without calling Square. Settles a refund flagged
   * for review, and records dashboard refunds nothing else saw. Cannot be
   * combined with `refund`.
   */
  refundedInSquare?: boolean;
}

export interface CancelRegistrationResponse {
  registration: Registration;
  /** Square refund ID if refund was issued */
  refundId?: string;
}

// ============================================================================
// Move Registration to another class (Admin)
// ============================================================================

export interface GetRegistrationMoveTargetsRequest {
  /** The registration to move. */
  id: string;
}

/** A class the registration could move to: published, ahead, with room for it. */
export interface RegistrationMoveTarget {
  classId: string;
  name: string;
  /** The first session. */
  startsAt: Date;
  sessionCount: number;
  /** Per spot, before tax. */
  priceCents: number;
  openSpots: number;
}

export interface GetRegistrationMoveTargetsResponse {
  /** Soonest first. */
  targets: RegistrationMoveTarget[];
}

export interface MoveRegistrationRequest {
  id: string;
  targetClassId: string;
  /** Email the customer that their spot on the new class is reserved. */
  emailCustomer: boolean;
  /** Added to the staff notes on both registrations, e.g. how a price difference is settled. */
  note?: string;
}

export interface MoveRegistrationResponse {
  /** The original, now cancelled without a refund. */
  original: Registration;
  /** The new one, holding the seat and the payment. */
  registration: Registration;
  /** Whether an email to the customer was queued. */
  emailed: boolean;
}

// ============================================================================
// Calculate Registration Cost (Public - for checkout form)
// ============================================================================

export interface CalculateRegistrationCostRequest {
  classId: string;
  quantity: number;
  discountCode?: string;
}

export interface CalculateRegistrationCostResponse {
  /**
   * Quantity the server priced for. Echoed back so the UI cost summary
   * can render the canonical multiplier rather than a locally-derived one
   * (which can silently drift from what the backend actually used).
   */
  quantity: number;
  /** Per-attendee price the server used (class price at calc time). */
  pricePerItemCents: number;
  /** Original price (pricePerItemCents * quantity) */
  originalCostCents: number;
  /** Discount amount applied */
  discountAmountCents: number;
  /** Post-discount subtotal (pre-tax) */
  finalCostCents: number;
  /** Tax rate as percentage (e.g., 6.0) */
  taxRatePercent: number;
  /** Tax amount in cents */
  taxAmountCents: number;
  /** Total to charge (subtotal + tax) */
  totalCents: number;
  /** Description of discount applied */
  discountDescription?: string;
}

// ============================================================================
// Create Registration (Public - with payment)
// ============================================================================

export interface CreateRegistrationRequest {
  classId: string;
  customerEmail: string;
  customerName: string;
  customerPhone?: string;
  /** The buyer ticked "Add me to your mailing list". Only `true` counts as consent. */
  marketingOptIn?: boolean;
  /** The two "Text me" boxes. Only `true` counts as consent to each. */
  textReminderOptIn?: boolean;
  textReviewOptIn?: boolean;
  /**
   * Total spots requested. The server cross-checks against
   * `1 + additionalAttendees.length` so the client and persisted record can
   * never disagree on capacity.
   */
  quantity: number;
  /** Extra people on the registration. Per-attendee name and email are both optional. */
  additionalAttendees?: Attendee[];
  /** The first seat is a gift for someone else. */
  gift?: RegistrationGiftInput;
  /**
   * Private-hours classes only: ISO start of the hour being booked. Must be
   * one of the class's sessions. Required for a private-hours class.
   */
  slotStart?: string;
  /**
   * Private-hours classes only: roughly how many people are coming, 1 to the
   * class's largest group. Required for a private-hours class.
   */
  groupSize?: number;
  discountCode?: string;
  notes?: string;
  /**
   * Nonce from Square Web Payments SDK (card tokenization). Empty when a gift
   * card (`giftCardNonce`) covers the whole order and no card is needed.
   */
  paymentNonce: string;
  /**
   * Token from the Web Payments SDK gift card field (#301). When set, the
   * gift card pays first and the card pays whatever is left. The server reads
   * the card's balance from Square; no amount is taken from the browser.
   */
  giftCardNonce?: string;
  /**
   * How the buyer paid (card form, Apple Pay, Google Pay, or a gift card
   * covering it all). Advisory, for reporting; stored on the registration.
   */
  paymentMethod?: CheckoutPaymentMethod;
  /** Signed agreement data for required-at-checkout agreements */
  agreements?: InlineAgreementSigningData[];
  /**
   * Browser-captured Meta ad attribution (`_fbp` / `_fbc` / page URL).
   * Advisory only — persisted on the registration and forwarded to the Meta
   * CAPI `Purchase` event by `sendRegistrationConversion`.
   */
  metaAttribution?: MetaAttributionPayload;
  /**
   * Browser-captured GA4 client + session ids. Advisory only — persisted on the
   * registration so the server-side GA4 `purchase` joins the buyer's session.
   */
  gaAttribution?: GaAttributionPayload;
  /**
   * The buyer saw that this email is already registered for the class and
   * chose to register again (another child, a friend). Without it, a second
   * registration by the same email is refused so an impatient double
   * submission can never charge twice.
   */
  registerAgain?: boolean;
}

export interface CreateRegistrationResponse {
  registration: Registration;
  confirmationNumber: string;
  /** Signing URL for deferred agreements (included in email too) */
  waiverUrl?: string;
  /** True if all agreements were signed at checkout */
  agreementsSigned?: boolean;
}

// ============================================================================
// Create Registration Checkout Link (Public - Square-hosted checkout fallback)
// ============================================================================

/**
 * Request for a Square-hosted checkout Payment Link. Same fields as
 * CreateRegistrationRequest MINUS the card `paymentNonce` — the buyer pays on
 * Square's own hosted page instead of tokenizing a card inline. This is the
 * fallback used when the embedded Web Payments SDK can't initialize (e.g.
 * Safari ITP blocking its cross-origin iframe).
 */
export interface CreateRegistrationCheckoutLinkRequest {
  classId: string;
  customerEmail: string;
  customerName: string;
  customerPhone?: string;
  /** The buyer ticked "Add me to your mailing list". Only `true` counts as consent. */
  marketingOptIn?: boolean;
  /** The two "Text me" boxes. Only `true` counts as consent to each. */
  textReminderOptIn?: boolean;
  textReviewOptIn?: boolean;
  quantity: number;
  additionalAttendees?: Attendee[];
  /** The first seat is a gift for someone else. */
  gift?: RegistrationGiftInput;
  /** Private-hours classes only: ISO start of the hour being booked. */
  slotStart?: string;
  /** Private-hours classes only: roughly how many people are coming. */
  groupSize?: number;
  discountCode?: string;
  notes?: string;
  agreements?: InlineAgreementSigningData[];
  /**
   * URL to send the buyer back to after paying on Square's hosted page —
   * normally the class page. The server appends `?reg=<registrationId>` and
   * only honors it when its origin is in the CORS allowlist (open-redirect
   * guard). The returned registration is the source of truth; the param is a
   * pointer the widget verifies by lookup, never proof of payment.
   */
  returnUrl?: string;
  /**
   * Browser-captured Meta ad attribution. Matters MORE on this path than the
   * inline one: Square's hosted page redirects off-site, so no browser Pixel
   * `Purchase` ever fires and the server event is the only signal.
   */
  metaAttribution?: MetaAttributionPayload;
  /** Browser-captured GA4 client + session ids (see CreateRegistrationRequest). */
  gaAttribution?: GaAttributionPayload;
  /** See CreateRegistrationRequest.registerAgain. */
  registerAgain?: boolean;
}

export interface CreateRegistrationCheckoutLinkResponse {
  /** Square-hosted checkout URL to redirect the buyer to. */
  checkoutUrl: string;
  /** The reserved (pending) registration id — also the Square order referenceId. */
  registrationId: string;
  /** Confirmation number stamped on the reserved registration. */
  confirmationNumber: string;
}

// ============================================================================
// Get Registration Status (Public - hosted-checkout return lookup)
// ============================================================================

/**
 * Public lookup by registration id, used when Square redirects the buyer back
 * to the class page (`?reg=<id>`) after a hosted checkout. Lets the widget
 * VERIFY the payment landed (the webhook is the source of truth) rather than
 * trust the query param, so a returning buyer sees a real confirmation instead
 * of a blank form (and doesn't pay twice). Confirmation details are returned
 * ONLY for a confirmed registration.
 */
export interface GetRegistrationStatusRequest {
  registrationId: string;
}

export interface GetRegistrationStatusResponse {
  /** 'not-found' when no such registration; otherwise the registration status. */
  status: 'not-found' | 'pending' | 'confirmed' | 'cancelled' | 'refunded' | 'no-show';
  /** Present only when status is 'confirmed'. */
  confirmation?: {
    confirmationNumber?: string;
    className: string;
    customerName: string;
    customerEmail: string;
    quantity: number;
    pricePaidCents: number;
    /** Private hours: ISO start of the hour booked. */
    slotStart?: string;
    /** Set when the first seat is a gift. */
    gift?: { recipientName: string; sendTo: RegistrationGift['sendTo'] };
  };
}

/** What the buyer fills in to give a seat. The print link is the server's. */
export type RegistrationGiftInput = Omit<RegistrationGift, 'printToken'>;

/** The printable card for a seat given as a gift (the admin app's /gift-seat page). */
export interface GetGiftSeatRequest {
  /** The part of the emailed link after `#`. */
  token: string;
}

export interface GetGiftSeatResponse {
  recipientName: string;
  fromName: string;
  message?: string;
  className: string;
  /** "Saturday, January 23, 2027", or a range for a series. */
  classDate: string;
  classTime?: string;
  location: string;
  whatToBring?: string;
  imageUrl?: string;
}

/**
 * The website's cancel page: find a class registration by its confirmation
 * number and the email it was booked with.
 */
export interface LookupRegistrationForCancellationRequest {
  confirmationNumber: string;
  email: string;
}

export type LookupRegistrationForCancellationResponse =
  | { found: false }
  | {
      found: true;
      className: string;
      /** ISO start of the class's first session, or of the booked hour. */
      startsAt?: string;
      /**
       * ISO free cancellation deadline, present ONLY while it is still ahead.
       * Absent means the page says nothing about cancelling.
       */
      freeCancellationUntil?: string;
      /** The customer already asked to cancel; Katie has the request. */
      cancellationRequested: boolean;
      status: 'confirmed' | 'cancelled' | 'refunded';
      amountPaidCents: number;
      /** What has gone back so far. */
      refundedCents: number;
      /**
       * Whether cancelling refunds straight away, or goes to Katie to finish.
       * Present with `freeCancellationUntil`. A preview: the cancellation
       * itself decides again.
       */
      cancelledBy?: 'online' | 'katie';
    };

/** Cancel one's own class registration before its free cancellation date. */
export interface CancelOwnRegistrationRequest {
  confirmationNumber: string;
  email: string;
  /**
   * Why, from the page's list. Absent from pages published before it asked.
   * An unknown value is ignored: a reason never holds up a refund.
   */
  reason?: CancellationReason;
}

/**
 * - `cancelled`: done, and `refundedCents` is on its way back (0 if nothing
 *   was paid)
 * - `requested`: Katie will finish it. `refundedCents` is any part Square
 *   already accepted.
 * - `in-progress`: another try holds it, or the last step did not save.
 *   Looking it up again in a few minutes shows where it stands.
 */
export type CancelOwnRegistrationResponse =
  | { outcome: 'cancelled'; refundedCents: number }
  | { outcome: 'requested'; refundedCents: number }
  | { outcome: 'in-progress' };

/**
 * Ask Katie to cancel a registration before its free cancellation date. Only
 * cancel pages published before online cancellation still send this.
 */
export interface RequestRegistrationCancellationRequest {
  confirmationNumber: string;
  email: string;
}

export interface RequestRegistrationCancellationResponse {
  ok: true;
  /** ISO free cancellation deadline the request was made under. */
  freeCancellationUntil: string;
}
